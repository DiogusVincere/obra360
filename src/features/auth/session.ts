import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { AUTH_STORAGE_KEY, supabase } from '@/services/supabase'
import { bindNextEmail, clearNext, consumeNext, saveNext } from './next'
import { cacheOwners, clearAllCache, clearUserCache } from '@/features/offline/cache'
import { offlineDbExists } from '@/features/offline/rawDb'
import { enterReadOnly, leaveReadOnly, probeRecovery, readOnlyIdentity, readOnlyOffline, readStoredIdentity, resolveReadOnlyStartup } from '@/features/offline/readOnlyMode'
import { freezeSubmissions } from '@/features/offline/sync'
import { classifyIdentityChange, handleIdentityChange } from './identity'
import { cleanupBarrier } from '@/features/offline/cleanupBarrier'

const RECOVERY_POLL_MS = 30_000
const SLOW_REFRESH_MS = 3000
function storedExpired(): boolean {
  try {
    const exp = (JSON.parse(safeStored() ?? 'null') as { expires_at?: unknown } | null)?.expires_at
    return typeof exp === 'number' && exp * 1000 <= Date.now()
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

  const identityDeps = (email?: string) => ({
    freeze: freezeSubmissions,
    clearNext,
    consumeNext: () => consumeNext(email),
    saveResume: (path: string) => saveNext(path),
    settle: () => cleanupBarrier(),
    go: (url: string) => window.location.replace(url),
    path: () => window.location.pathname + window.location.search,
  })

  /** Rede de volta com o modo só leitura ligado: renova a sessão (mesmo usuário → sai do modo e solta a fila). */
  async function tryRecover() {
    const frozen = readOnlyIdentity.value
    if (!frozen || recovering) return
    recovering = true
    try {
      const outcome = await probeRecovery(frozen.uid, async () => {
        const { data, error } = await supabase.auth.getSession()
        return { uid: data.session?.user.id ?? null, networkError: !!error && isAuthRetryableFetchError(error) }
      })
      if (outcome === 'offline') return
      stopRecoveryWatch()
      leaveReadOnly()
      if (outcome === 'recovered') {
        // Recarrega: as telas refazem a leitura pela rede e a fila volta a ser enviada na abertura.
        window.location.reload()
        return
      }
      // Token recusado/revogado (ou outra conta): como hoje, /entrar limpo (caminho guardado na aba, sem query nem token).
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
    // passados 3 s, segue como "sem rede" (a renovação continua em segundo plano e o modo só leitura a espera).
    const pending = supabase.auth.getSession()
    const slow = storedExpired() ? await Promise.race([pending, new Promise<'slow'>((r) => setTimeout(() => r('slow'), SLOW_REFRESH_MS))]) : await pending
    const { data, error } = slow === 'slow' ? { data: { session: null }, error: null } : slow
    session.value = data.session
    // Sem rede e com o login vencido: mostra a cópia do aparelho só para leitura, se (e só se) ela for do mesmo dono.
    const frozen = await resolveReadOnlyStartup({
      sessionUid: data.session?.user.id ?? null,
      stored: readStoredIdentity(safeStored()),
      networkDown: slow === 'slow' || !navigator.onLine || (!!error && isAuthRetryableFetchError(error)),
      cacheOwners: async () => ((await offlineDbExists()) ? cacheOwners() : []),
    })
    if (frozen) { enterReadOnly(frozen); startRecoveryWatch() }
    // Uma inscrição só, mesmo com init repetido (HMR, testes).
    subscription?.unsubscribe()
    subscription = supabase.auth.onAuthStateChange((_event, s) => {
      const previous = session.value?.user.id ?? null
      session.value = s
      // Sessão perdida de vez ou outra pessoa assumiu (outra aba): recarrega a aba, sem deixar tela nem store de quem saiu.
      void handleIdentityChange(classifyIdentityChange(previous, s?.user.id ?? null), identityDeps(s?.user.email), { intentional: signingOut })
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
    if (user.value) await clearUserCache(user.value.id).catch(() => undefined)
    signingOut = true
    try {
      // Sem rede o servidor não responde: encerra só neste aparelho (apaga a sessão e o token guardados).
      const { error } = await supabase.auth.signOut()
      if (error) await supabase.auth.signOut({ scope: 'local' })
    } finally { signingOut = false }
    if (readOnlyOffline.value) {
      // Modo só leitura: não há sessão em memória, então o supabase-js não avisa; apaga a sessão guardada e a cópia.
      stopRecoveryWatch()
      try { localStorage.removeItem(AUTH_STORAGE_KEY) } catch { /* armazenamento bloqueado */ }
      await clearAllCache().catch(() => undefined)
      leaveReadOnly()
    }
  }

  return { session, user, ready, init, sendMagicLink, signOut, readOnly: readOnlyOffline, tryRecover }
})
