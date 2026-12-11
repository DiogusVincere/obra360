import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { AUTH_STORAGE_KEY, supabase } from '@/services/supabase'
import { bindNextEmail, clearNext, consumeNext, saveNext } from './next'
import { clearAllCacheLazy, clearUserCacheLazy, whenOfflineStarted } from '@/features/offline/lazy'
import { cacheOwnersRaw, offlineDbExists } from '@/features/offline/rawDb'
import { claimRecoveryReload, enterReadOnly, EXPIRY_MARGIN_MS, probeRecovery, readOnlyIdentity, readOnlyOffline, readStoredIdentity, recentRecoveryReload, resolveReadOnlyStartup } from '@/features/offline/readOnlyMode'
import { classifyIdentityChange, handleIdentityChange } from './identity'
import { condemnTab, isTabCondemned, setExpectedUser } from '@/services/pinnedUser'
import { runTransitionHooks, switching } from './transition'
import { currentPath, goTo, onCallbackPage } from './navigation'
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
/** Espera `promise`, no máximo `ms`. */
const within = (promise: Promise<unknown>, ms: number) =>
  Promise.race([promise.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, ms))])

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

  let recovering = false
  let recoveryTimer: ReturnType<typeof setInterval> | null = null

  const freezeSubmissions = () => whenOfflineStarted((m) => m.freezeSubmissions())

  /** Entra em transição: tela oculta e inerte, fila congelada, dono da aba travado (só o reload libera). */
  function beginTransition() {
    condemnTab()
    freezeSubmissions()
    switching.value = true
    clearNext()
    // <dialog> modal fica acima de qualquer z-index: fecha os abertos.
    document.querySelectorAll('dialog[open]').forEach((d) => (d as HTMLDialogElement).close())
  }

  /** Dependências da transição de identidade (único ponto: onAuthStateChange e tryRecover). */
  const identityDeps = (previous: string | null, email?: string, previousEmail?: string) => ({
    freeze: freezeSubmissions,
    clearNext,
    consumeNext: () => consumeNext(email),
    // A rota de quem perdeu a sessão só vale para o e-mail dele.
    saveResume: (path: string) => { if (previousEmail) saveNext(path, undefined, undefined, previousEmail) },
    begin: beginTransition,
    settle: async () => { await runTransitionHooks(previous); await cleanupBarrier() },
    go: goTo,
    path: currentPath,
  })

  /** Rede de volta com o modo só leitura ligado: renova a sessão (mesmo usuário → sai do modo e solta a fila). */
  async function tryRecover() {
    const frozen = readOnlyIdentity.value
    // Sem rede (navigator offline) não há o que sondar: cada tentativa seguraria o supabase-js por ~25 s.
    if (!frozen || recovering || !navigator.onLine || isTabCondemned()) return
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
      await handleIdentityChange(outcome === 'switched' ? 'switched' : 'lost', identityDeps(frozen.uid, undefined, frozen.email ?? undefined), { intentional: false })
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
      // Aba condenada: nenhum evento muda mais nada (nem o dono, nem a sessão em memória, nem uma segunda transição).
      if (isTabCondemned()) return
      // Em modo só leitura o dono da tela é a identidade congelada: logout ou troca em outra aba também recarrega esta.
      const frozenUid = event === 'SIGNED_OUT' || event === 'SIGNED_IN' ? readOnlyIdentity.value?.uid ?? null : null
      const previous = session.value?.user.id ?? frozenUid
      const previousEmail = session.value?.user.email
      const nextId = s?.user.id ?? null
      const onCallback = onCallbackPage()
      let change = classifyIdentityChange(previous, nextId)
      // Aba sem ninguém que passa a ter usuário por login em outra aba: recarrega (não herda tela nem convite aberto).
      if (change === 'none' && !previous && nextId && !onCallback) change = 'switched'
      if (s && readOnlyIdentity.value?.uid === s.user.id) setTimeout(() => void tryRecover(), 0)
      if (change === 'none') {
        session.value = s
        if (!previous && s) setExpectedUser(s.user.id)
        return
      }
      // Transição: `session.value` fica como estava (a identidade anterior); o reload traz a nova.
      void handleIdentityChange(change, identityDeps(previous, s?.user.email, previousEmail), { intentional: false })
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
    if (isTabCondemned()) return
    const uid = user.value?.id
    // Antes de qualquer espera: tela oculta, fila congelada, destino apagado. Nada depende da rede daqui em diante.
    beginTransition()
    stopRecoveryWatch()
    try {
      // O cache de leitura sai com o usuário; a fila pendente fica e volta a ser enviada no próximo login dele.
      if (uid) await within(clearUserCacheLazy(uid), 3000)
      // Sem rede o servidor não responde: encerra só neste aparelho (o token no servidor vale até expirar).
      await within(supabase.auth.signOut(), 4000)
      await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined)
      // Em qualquer modo: sessão guardada e cópia saem do aparelho.
      try { localStorage.removeItem(AUTH_STORAGE_KEY) } catch { /* armazenamento bloqueado */ }
      await within(clearAllCacheLazy(), 3000)
    } finally {
      goTo('/entrar')
    }
  }

  return { session, user, ready, init, sendMagicLink, signOut, readOnly: readOnlyOffline, tryRecover }
})
