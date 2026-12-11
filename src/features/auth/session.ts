import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { AUTH_STORAGE_KEY, supabase } from '@/services/supabase'
import { bindNextEmail, clearNext, consumeNext, saveNext } from './next'
import { cacheOwners, clearAllCache, clearUserCache } from '@/features/offline/cache'
import { offlineDbExists } from '@/features/offline/rawDb'
import { claimRecoveryReload, enterReadOnly, lockWrites, probeRecovery, readOnlyExpired, readOnlyIdentity, readOnlyOffline, readStoredIdentity, READ_ONLY_MAX_AGE_MS, recentRecoveryReload, resolveReadOnlyStartup, tokenIsFresh, unlockWrites, type FrozenIdentity } from '@/features/offline/readOnlyMode'
import { freezeSubmissions } from '@/features/offline/sync'
import { classifyIdentityChange, handleIdentityChange } from './identity'
import { setExpectedUser } from '@/services/pinnedUser'
import { runTransitionHooks, switching } from './transition'
import { cleanupBarrier } from '@/features/offline/cleanupBarrier'
import { setExpectedUser } from '@/services/pinnedUser'
import { runTransitionHooks, switching } from './transition'

const RECOVERY_POLL_MS = 30_000
const SLOW_REFRESH_MS = 3000
const AUTH_CHANNEL = 'obra360-auth'
function storedExpired(): boolean {
  // Vale o `exp` do próprio JWT (o `expires_at` guardado é editável); sem JWT legível conta como vencido.
  try {
    const token = (JSON.parse(safeStored() ?? 'null') as { access_token?: unknown } | null)?.access_token
    return !tokenIsFresh(typeof token === 'string' ? token : null) && typeof token === 'string'
  } catch { return false }
}
function safeStored(): string | null {
  try { return localStorage.getItem(AUTH_STORAGE_KEY) } catch { return null }
}

export const useSessionStore = defineStore('session', () => {
  const session = ref<Session | null>(null)
  const ready = ref(false)
  // Em modo só leitura (sem rede e login vencido) o usuário é o dono da cópia do aparelho: só id e e-mail.
  const user = computed<{ id: string; email?: string } | null>(() => {
    if (session.value) return session.value.user
    const frozen = readOnlyIdentity.value
    return frozen ? { id: frozen.uid, email: frozen.email ?? undefined } : null
  })
  let subscription: { unsubscribe(): void } | null = null
  let signingOut = false
  let recovering = false
  let recoveryTimer: ReturnType<typeof setInterval> | null = null

  const identityDeps = (email?: string, previousEmail?: string) => ({
    freeze: freezeSubmissions,
    clearNext,
    consumeNext: () => consumeNext(email),
    // A rota de quem perdeu a sessão só vale para o e-mail dele.
    saveResume: (path: string) => saveNext(path, undefined, undefined, previousEmail ?? readOnlyIdentity.value?.email ?? undefined),
    begin: () => { switching.value = true },
    settle: async () => { await runTransitionHooks(); await cleanupBarrier() },
    go: (url: string) => window.location.replace(url),
    path: () => window.location.pathname + window.location.search,
  })

  /** Rede de volta com o modo só leitura ligado: renova a sessão (mesmo usuário → sai do modo e solta a fila). */
  async function tryRecover() {
    const frozen = readOnlyIdentity.value
    // Sem rede (navigator offline) não há o que sondar: cada tentativa seguraria o supabase-js por ~25 s.
    if (!frozen || recovering || !navigator.onLine) return
    recovering = true
    try {
      const outcome = await probeRecovery(frozen.uid, async () => {
        const { data, error } = await supabase.auth.getSession()
        // Só erro de rede conta como "ainda sem rede"; sessão nula sem erro ou erro definitivo é recusa do servidor.
        return { uid: data.session?.user.id ?? null, networkError: !!error && isAuthRetryableFetchError(error) }
      })
      if (outcome === 'offline') return
      // As gravações continuam bloqueadas (modo mantido) até a página recarregar ou a troca de identidade terminar.
      if (outcome === 'recovered') {
        // No máximo um recarregamento de recuperação por aba/janela: com rede lenta ou relógio errado não há laço.
        if (!claimRecoveryReload()) return
        stopRecoveryWatch()
        window.location.reload()
        return
      }
      stopRecoveryWatch()
      // Token recusado/revogado (ou outra conta): /entrar limpo (caminho guardado na aba, sem query nem token).
      session.value = null
      await handleIdentityChange(outcome === 'switched' ? 'switched' : 'lost', identityDeps())
    } catch {
      // Falha inesperada da sondagem: continua em leitura e tenta de novo no próximo gatilho.
    } finally {
      recovering = false
    }
  }
  let expiryTimer: ReturnType<typeof setTimeout> | null = null
  let channel: BroadcastChannel | null = null
  /** A cópia passou do prazo (ou o relógio ficou incoerente): bloqueia a tela, apaga a cópia e vai a /entrar. */
  async function expireReadOnly() {
    if (!readOnlyIdentity.value) return
    stopRecoveryWatch()
    freezeSubmissions()
    await clearAllCache().catch(() => undefined)
    session.value = null
    await handleIdentityChange('lost', identityDeps())
  }
  function scheduleExpiry(identity: FrozenIdentity) {
    if (expiryTimer) clearTimeout(expiryTimer)
    const wait = Math.max(0, identity.expiresAtMs + READ_ONLY_MAX_AGE_MS - Date.now())
    expiryTimer = setTimeout(() => void expireReadOnly(), Math.min(wait, 2 ** 31 - 1))
  }
  function otherTabSignedOut() {
    if (!user.value) return
    freezeSubmissions()
    stopRecoveryWatch()
    try { localStorage.removeItem(AUTH_STORAGE_KEY) } catch { /* armazenamento bloqueado */ }
    void handleIdentityChange('lost', identityDeps(), { intentional: true })
  }
  function announceSignOut() {
    try { channel?.postMessage({ type: 'signout' }) } catch { /* sem canal: as outras abas veem o armazenamento mudar */ }
  }
  function startRecoveryWatch() {
    window.addEventListener('online', onRecoveryTrigger)
    document.addEventListener('visibilitychange', onRecoveryTrigger)
    // Rede "ligada" porém sem alcance (ou servidor fora): o evento online não vem; tenta de tempos em tempos.
    recoveryTimer = setInterval(onRecoveryTrigger, RECOVERY_POLL_MS)
  }
  function stopRecoveryWatch() {
    window.removeEventListener('online', onRecoveryTrigger)
    document.removeEventListener('visibilitychange', onRecoveryTrigger)
    if (recoveryTimer) clearInterval(recoveryTimer)
    recoveryTimer = null
  }
  function onRecoveryTrigger() {
    if (document.visibilityState === 'hidden') return
    const frozen = readOnlyIdentity.value
    if (frozen && readOnlyExpired(frozen)) { void expireReadOnly(); return }
    void tryRecover()
  }

  async function init() {
    // Token vencido sem rede: o supabase-js tenta renovar por ~25 s antes de desistir. Não prende a abertura do app:
    // passados 3 s, segue como "sem rede" (a renovação continua em segundo plano e o resultado dela decide em seguida:
    // resposta definitiva de recusa leva a /entrar; renovada, o modo sai). Depois de um recarregamento de recuperação
    // espera o resultado real (sem atalho pelo relógio, que pode estar errado).
    stopRecoveryWatch()
    if (!channel && typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(AUTH_CHANNEL)
      channel.onmessage = (e: MessageEvent) => { if ((e.data as { type?: string } | null)?.type === 'signout') otherTabSignedOut() }
    }
    const pending = supabase.auth.getSession()
    // Só libera a cópia sem esperar quando o aparelho diz que está sem rede; com rede espera o resultado do servidor.
    const slow = storedExpired() && !recentRecoveryReload() && !navigator.onLine
      ? await Promise.race([pending, new Promise<'slow'>((r) => setTimeout(() => r('slow'), SLOW_REFRESH_MS))]) : await pending
    const { data, error } = slow === 'slow' ? { data: { session: null }, error: null } : slow
    session.value = data.session
    setExpectedUser(data.session?.user.id ?? null)
    // Sem rede e com o login vencido: mostra a cópia do aparelho só para leitura, se (e só se) ela for do mesmo dono.
    const frozen = await resolveReadOnlyStartup({
      sessionUid: data.session?.user.id ?? null,
      stored: readStoredIdentity(safeStored()),
      // Resposta definitiva de autenticação (401/403, token recusado) vence sempre: nunca vira só leitura.
      networkDown: slow === 'slow' || (error ? isAuthRetryableFetchError(error) : !navigator.onLine),
      cacheOwners: async () => ((await offlineDbExists()) ? cacheOwners() : []),
    })
    // Token vencido sem refresh confirmado pelo servidor: gravações bloqueadas até um token novo chegar.
    if (data.session && !tokenIsFresh(data.session.access_token)) lockWrites()
    if (frozen) {
      enterReadOnly(frozen)
      setExpectedUser(frozen.uid)
      scheduleExpiry(frozen)
      startRecoveryWatch()
      if (slow === 'slow') void pending.then(() => undefined, () => undefined).then(() => tryRecover())
    }
    // Uma inscrição só, mesmo com init repetido (HMR, testes).
    subscription?.unsubscribe()
    subscription = supabase.auth.onAuthStateChange((event, s) => {
      // Em modo só leitura o dono da tela é a identidade congelada: logout ou troca em outra aba também recarrega esta.
      const frozenUid = event === 'SIGNED_OUT' || event === 'SIGNED_IN' ? readOnlyIdentity.value?.uid ?? null : null
      const previous = session.value?.user.id ?? frozenUid
      const previousEmail = session.value?.user.email ?? readOnlyIdentity.value?.email ?? undefined
      session.value = s
      // Login nesta aba (não havia ninguém): a aba passa a pertencer a quem entrou.
      if (!previous && s) setExpectedUser(s.user.id)
      if (s && tokenIsFresh(s.access_token) && event !== 'INITIAL_SESSION') unlockWrites()
      if (s && readOnlyIdentity.value?.uid === s.user.id) setTimeout(() => void tryRecover(), 0)
      // Sessão perdida de vez ou outra pessoa assumiu (outra aba): recarrega a aba, sem deixar tela nem store de quem saiu.
      void handleIdentityChange(classifyIdentityChange(previous, s?.user.id ?? null), identityDeps(s?.user.email, previousEmail), { intentional: signingOut })
    }).data.subscription
    ready.value = true
  }

  async function sendMagicLink(email: string, next?: string) {
    // Sem destino na URL, vale o que já está guardado na aba (ex.: convite); nunca sobrescreve com '/'.
    if (next) saveNext(next, undefined, undefined, email)
    else bindNextEmail(email)
    const redirectTo = `${window.location.origin}/auth/callback`
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: redirectTo } })
    if (error) throw error
  }

  async function signOut() {
    // Modo só leitura: o supabase-js seguraria o "sair" por ~25 s (renovação sem rede em andamento). Sai na hora: apaga a
    // sessão guardada e a cópia e recarrega em /entrar (descarta telas e stores). A revogação no servidor é descartada:
    // o refresh token vale até expirar. O modo só termina com o recarregamento.
    if (readOnlyOffline.value) {
      freezeSubmissions()
      stopRecoveryWatch()
      try { localStorage.removeItem(AUTH_STORAGE_KEY) } catch { /* armazenamento bloqueado */ }
      await clearAllCache().catch(() => undefined)
      announceSignOut()
      await cleanupBarrier()
      identityDeps().go('/entrar')
      return
    }
    // O cache de leitura sai com o usuário; a fila pendente fica e volta a ser enviada no próximo login dele.
    if (user.value) await clearUserCache(user.value.id).catch(() => undefined)
    signingOut = true
    try {
      // Sem rede o servidor não responde: encerra só neste aparelho (o token no servidor vale até expirar).
      const { error } = await supabase.auth.signOut()
      if (error) await supabase.auth.signOut({ scope: 'local' })
    } catch { /* o aparelho é limpo abaixo de qualquer jeito */ } finally { signingOut = false }
    // Em qualquer modo: sessão guardada e cópia saem do aparelho.
    stopRecoveryWatch()
    try { localStorage.removeItem(AUTH_STORAGE_KEY) } catch { /* armazenamento bloqueado */ }
    await clearAllCache().catch(() => undefined)
    announceSignOut()
    // Um refresh em curso (nesta ou noutra aba) pode ter regravado a sessão depois do logout: remove de novo.
    setTimeout(() => { try { localStorage.removeItem(AUTH_STORAGE_KEY) } catch { /* bloqueado */ } }, 2000)
  }

  return { session, user, ready, init, sendMagicLink, signOut, readOnly: readOnlyOffline, tryRecover }
})
