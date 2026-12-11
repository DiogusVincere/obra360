import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { AUTH_STORAGE_KEY, supabase } from '@/services/supabase'
import { bindNextEmail, clearNext, consumeNext, saveNext } from './next'
import { clearAllCacheLazy, clearUserCacheLazy, whenOfflineStarted } from '@/features/offline/lazy'
import { cacheOwnersRaw, offlineDbExists } from '@/features/offline/rawDb'
import { claimRecoveryReload, enterReadOnly, EXPIRY_MARGIN_MS, probeRecovery, readOnlyIdentity, readOnlyOffline, readStoredIdentity, recentRecoveryReload, resolveReadOnlyStartup } from '@/features/offline/readOnlyMode'
import { classifyIdentityChange, handleIdentityChange } from './identity'
import { setExpectedUser } from '@/services/pinnedUser'
import { runTransitionHooks, switching } from './transition'
import { cleanupBarrier } from '@/features/offline/cleanupBarrier'

const RECOVERY_POLL_MS = 30_000
const SLOW_REFRESH_MS = 3000
function storedExpired(): boolean {
  try {
    const exp = (JSON.parse(safeStored() ?? 'null') as { expires_at?: unknown } | null)?.expires_at
    return typeof exp === 'number' && exp * 1000 - Date.now() < EXPIRY_MARGIN_MS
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
    // Fila só existe se foi ligada nesta aba (o portal não baixa o Dexie); sem fila, não há o que congelar.
    freeze: () => whenOfflineStarted((m) => m.freezeSubmissions()),
    clearNext,
    consumeNext: () => consumeNext(email),
    // A rota de quem perdeu a sessão só vale para o e-mail dele.
    saveResume: (path: string) => saveNext(path, undefined, undefined, previousEmail),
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
  function onRecoveryTrigger() { if (document.visibilityState !== 'hidden') void tryRecover() }

  async function init() {
    // Token vencido sem rede: o supabase-js tenta renovar por ~25 s antes de desistir. Não prende a abertura do app:
    // passados 3 s, segue como "sem rede" (a renovação continua em segundo plano e o resultado dela decide em seguida:
    // resposta definitiva de recusa leva a /entrar; renovada, o modo sai). Depois de um recarregamento de recuperação
    // espera o resultado real (sem atalho pelo relógio, que pode estar errado).
    stopRecoveryWatch()
    const pending = supabase.auth.getSession()
    const slow = storedExpired() && !recentRecoveryReload()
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
      cacheOwners: async () => ((await offlineDbExists()) ? cacheOwnersRaw() : []),
    })
    if (frozen) {
      enterReadOnly(frozen)
      startRecoveryWatch()
      if (slow === 'slow') void pending.then(() => undefined, () => undefined).then(() => tryRecover())
    }
    // Uma inscrição só, mesmo com init repetido (HMR, testes).
    subscription?.unsubscribe()
    subscription = supabase.auth.onAuthStateChange((event, s) => {
      // Em modo só leitura o dono da tela é a identidade congelada: logout ou troca em outra aba também recarrega esta.
      const frozenUid = event === 'SIGNED_OUT' || event === 'SIGNED_IN' ? readOnlyIdentity.value?.uid ?? null : null
      const previousSessionUid = session.value?.user.id ?? null
      const previous = previousSessionUid ?? frozenUid
      const previousEmail = session.value?.user.email
      session.value = s
      // Login nesta aba (não havia sessão): a aba passa a pertencer a quem entrou.
      if (!previousSessionUid && s) setExpectedUser(s.user.id)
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
    // O cache de leitura sai com o usuário; a fila pendente fica e volta a ser enviada no próximo login dele.
    if (user.value) await clearUserCacheLazy(user.value.id).catch(() => undefined)
    const wasReadOnly = readOnlyOffline.value
    signingOut = true
    try {
      // Sem rede o servidor não responde: encerra só neste aparelho (o token no servidor vale até expirar).
      const { error } = await supabase.auth.signOut()
      if (error) await supabase.auth.signOut({ scope: 'local' })
    } catch { /* o aparelho é limpo abaixo de qualquer jeito */ } finally { signingOut = false }
    // Em qualquer modo: sessão guardada e cópia saem do aparelho.
    stopRecoveryWatch()
    try { localStorage.removeItem(AUTH_STORAGE_KEY) } catch { /* armazenamento bloqueado */ }
    await clearAllCacheLazy().catch(() => undefined)
    // Em modo só leitura a tela tem dados do usuário e o supabase-js não emite evento (sem sessão em memória):
    // recarrega em /entrar para descartar telas e stores. O modo só termina com o recarregamento.
    if (wasReadOnly) {
      whenOfflineStarted((m) => m.freezeSubmissions())
      await cleanupBarrier()
      identityDeps().go('/entrar')
    }
  }

  return { session, user, ready, init, sendMagicLink, signOut, readOnly: readOnlyOffline, tryRecover }
})
