import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { AUTH_STORAGE_KEY, supabase } from '@/services/supabase'
import { bindNextEmail, clearNext, consumeNext, safeNext, saveNext } from './next'
import { clearAllCacheLazy, clearCacheOnSignOut, clearUserCacheLazy, freezeQueue } from '@/features/offline/lazy'
import { offlineDbExists } from '@/features/offline/rawDb'
import { claimRecoveryReload, enterReadOnly, lockWrites, probeRecovery, readOnlyExpired, readOnlyIdentity, readOnlyOffline, readStoredIdentity, setReadOnlyChecking, READ_ONLY_MAX_AGE_MS, recentRecoveryReload, resolveReadOnlyStartup, tokenIsFresh, unlockWrites, type FrozenIdentity } from '@/features/offline/readOnlyMode'
import { classifyIdentityChange, handleIdentityChange } from './identity'
import { condemnTab, isTabCondemned, setExpectedUser } from '@/services/pinnedUser'
import { leavePage, runTransitionHooks, switching } from './transition'
import { currentPath, onCallbackPage } from './navigation'
import { cleanupBarrier } from '@/features/offline/cleanupBarrier'

/** Espera `promise`, no máximo `ms`. */
const within = (promise: Promise<unknown>, ms: number) =>
  Promise.race([promise.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, ms))])

const RECOVERY_POLL_MS = 10_000
const SLOW_REFRESH_MS = 3000
/** Renovação que nunca responde, sem cópia para mostrar: depois disso a abertura segue sem sessão. */
export const REFRESH_LIMIT_MS = 15_000
const AUTH_CHANNEL = 'obra360-auth'
function safeStored(): string | null {
  try { return localStorage.getItem(AUTH_STORAGE_KEY) } catch { return null }
}
function storedToken(): string | null {
  try {
    const token = (JSON.parse(safeStored() ?? 'null') as { access_token?: unknown } | null)?.access_token
    return typeof token === 'string' ? token : null
  } catch { return null }
}
/** Apaga a sessão guardada, se ainda for desta pessoa: outra pode ter entrado em outra aba durante a espera. */
function dropStoredSession(uid: string | undefined) {
  try {
    const saved = JSON.parse(safeStored() ?? 'null') as { user?: { id?: unknown } } | null
    if (!uid || saved?.user?.id === uid) localStorage.removeItem(AUTH_STORAGE_KEY)
  } catch { /* armazenamento bloqueado ou ilegível: não há sessão utilizável */ }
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
  let recovering = false
  let recoveryTimer: ReturnType<typeof setInterval> | null = null
  let expiryTimer: ReturnType<typeof setTimeout> | null = null
  let channel: BroadcastChannel | null = null
  // Abertura que desistiu de esperar a renovação: se ela ainda der certo, a mesma pessoa volta ao endereço que abriu.
  let late: { uid: string; path: string } | null = null

  /** Entra em transição: tela oculta e inerte, fila congelada, dono da aba travado (só o reload libera). */
  function beginTransition(keepNext = false) {
    condemnTab()
    freezeQueue()
    switching.value = true
    // keepNext só no "sair e pedir outro link" do retorno do link: o destino segue preso ao e-mail/dica (next.ts) e expira em 15 min.
    if (!keepNext) clearNext()
    // <dialog> modal fica acima de qualquer z-index: fecha os abertos.
    document.querySelectorAll('dialog[open]').forEach((d) => (d as HTMLDialogElement).close())
  }

  const identityDeps = (opts: { email?: string; previousEmail?: string; previous?: string | null } = {}) => ({
    freeze: freezeQueue,
    clearNext,
    consumeNext: () => consumeNext(opts.email),
    // A rota de quem perdeu a sessão só vale para o e-mail dele.
    saveResume: (path: string) => {
      const mail = opts.previousEmail ?? readOnlyIdentity.value?.email ?? undefined
      if (mail) saveNext(path, undefined, undefined, mail)
    },
    begin: beginTransition,
    settle: async () => { await runTransitionHooks(opts.previous ?? readOnlyIdentity.value?.uid ?? null); await cleanupBarrier() },
    go: leavePage,
    path: currentPath,
  })

  /** Rede de volta com o modo só leitura ligado: renova a sessão (mesmo usuário → recarrega e solta a fila). */
  async function tryRecover() {
    const frozen = readOnlyIdentity.value
    // Sem rede (navigator offline) não há o que sondar: cada tentativa seguraria o supabase-js por ~25 s.
    if (!frozen || recovering || isTabCondemned() || !navigator.onLine) return
    recovering = true
    try {
      const outcome = await probeRecovery(frozen.uid, async () => {
        const { data, error } = await supabase.auth.getSession()
        // Só erro de rede conta como "ainda sem rede"; sessão nula sem erro ou erro definitivo é recusa do servidor.
        return { uid: data.session?.user.id ?? null, networkError: !!error && isAuthRetryableFetchError(error) }
      })
      // "Sair" começou durante a sondagem: recarregar agora manteria a sessão que ele ainda vai apagar.
      if (outcome === 'offline' || isTabCondemned()) return
      // As gravações continuam bloqueadas (modo mantido) até a página recarregar ou a troca de identidade terminar.
      if (outcome === 'recovered') {
        // No máximo um recarregamento de recuperação por aba/janela: com rede lenta ou relógio errado não há laço.
        if (!claimRecoveryReload()) return
        // A vigia continua ligada: se a pessoa cancelar a recarga, uma nova tentativa vem depois da janela acima.
        window.location.reload()
        return
      }
      stopRecoveryWatch()
      // Token recusado/revogado (ou outra conta): /entrar limpo (caminho guardado na aba, sem query nem token).
      await handleIdentityChange(outcome === 'switched' ? 'switched' : 'lost', identityDeps({ previous: frozen.uid }))
    } catch {
      // Falha inesperada da sondagem: continua em leitura e tenta de novo no próximo gatilho.
    } finally {
      recovering = false
    }
  }
  /** A cópia passou do prazo (ou o relógio ficou incoerente): bloqueia a tela, apaga a cópia e vai a /entrar. */
  async function expireReadOnly() {
    const frozen = readOnlyIdentity.value
    if (!frozen || isTabCondemned()) return
    stopRecoveryWatch()
    beginTransition()
    await within(clearAllCacheLazy(true), 3000)
    await handleIdentityChange('lost', identityDeps({ previous: frozen.uid }))
  }
  function scheduleExpiry(identity: FrozenIdentity) {
    if (expiryTimer) clearTimeout(expiryTimer)
    const wait = Math.max(0, identity.expiresAtMs + READ_ONLY_MAX_AGE_MS - Date.now())
    expiryTimer = setTimeout(() => void expireReadOnly(), Math.min(wait, 2 ** 31 - 1))
  }
  function otherTabSignedOut(uid: unknown) {
    // O aviso vale só para quem saiu: outra pessoa pode ter entrado nesta aba antes de ele chegar.
    if (!user.value || user.value.id !== uid || isTabCondemned()) return
    stopRecoveryWatch()
    dropStoredSession(user.value.id)
    void handleIdentityChange('lost', identityDeps({ previous: user.value.id }), { intentional: true })
  }
  function announceSignOut(uid: string | undefined) {
    try { channel?.postMessage({ type: 'signout', uid }) } catch { /* sem canal: as outras abas veem o armazenamento mudar */ }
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
    stopRecoveryWatch()
    if (!channel && typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(AUTH_CHANNEL)
      channel.onmessage = (e: MessageEvent<{ type?: string; uid?: unknown } | null>) => { if (e.data?.type === 'signout') otherTabSignedOut(e.data.uid) }
    }
    // Token vencido: o supabase-js tenta renovar por ~25 s antes de desistir sem rede. A abertura não espera tudo isso:
    // passados 3 s mostra a cópia só para leitura ("Verificando conexão…" se o aparelho diz que há rede) e a renovação
    // segue em segundo plano. O resultado decide: renovada, a aba recarrega; recusa (401/403) leva a /entrar; erro de
    // rede deixa a cópia só para leitura. Depois de um recarregamento de recuperação espera o resultado real (sem atalho
    // pelo relógio, que pode estar errado).
    const openedAs = readStoredIdentity(safeStored())
    const openedWith = storedToken()
    // Vale o `exp` do próprio JWT (o `expires_at` guardado é editável); sem JWT legível conta como vencido.
    const expired = !!openedWith && !tokenIsFresh(openedWith)
    // A sessão guardada é relida a cada decisão: se o servidor a recusou, o supabase-js já a apagou.
    // No retorno do link de login quem está entrando pode ser outra pessoa: a conta anterior não é mostrada.
    const callback = onCallbackPage()
    const readOnlyFor = async (sessionUid: string | null, networkDown: boolean) => callback ? null : resolveReadOnlyStartup({ sessionUid, networkDown,
      stored: readStoredIdentity(safeStored()), cacheOwners: async () => ((await offlineDbExists()) ? (await import('@/features/offline/cache')).cacheOwners() : []) })
    // TOKEN_REFRESHED só vem de uma renovação aceita pelo servidor: é a prova de que o token em mãos é novo.
    let renewed: string | undefined
    const renewal = supabase.auth.onAuthStateChange((event, s) => { if (event === 'TOKEN_REFRESHED') renewed = s?.access_token }).data.subscription
    const pending = supabase.auth.getSession()
    const giveUp = new Promise<null>((r) => { if (expired) setTimeout(() => r(null), REFRESH_LIMIT_MS) })
    const slow = expired && !recentRecoveryReload()
      ? await Promise.race([pending, new Promise<'slow'>((r) => setTimeout(() => r('slow'), SLOW_REFRESH_MS))]) : await Promise.race([pending, giveUp])
    let frozen = slow === 'slow' ? await readOnlyFor(null, true) : null
    // Sem cópia que possa ser mostrada, o atalho não serve: com rede, espera o resultado até o limite (senão a pessoa
    // iria a /entrar com uma sessão que ainda pode ser renovada, e perderia o endereço aberto).
    const answer = slow !== 'slow' ? slow : !frozen && navigator.onLine ? await Promise.race([pending, giveUp]) : null
    renewal.unsubscribe()
    late = !answer && !frozen && openedAs ? { uid: openedAs.uid, path: safeNext(currentPath()) } : null
    const { data, error } = answer ?? { data: { session: null }, error: null }
    session.value = data.session
    setExpectedUser(data.session?.user.id ?? null)
    // Sem rede e com o login vencido: mostra a cópia do aparelho só para leitura, se (e só se) ela for do mesmo dono.
    // Resposta definitiva de autenticação (401/403, token recusado) vence sempre: nunca vira só leitura.
    frozen ??= await readOnlyFor(data.session?.user.id ?? null, error ? isAuthRetryableFetchError(error) : !navigator.onLine)
    // A cópia passou do prazo e não há sessão: sai do aparelho agora, sem esperar o próximo login. A fila fica.
    if (!data.session && !frozen && openedAs && Date.now() - openedAs.expiresAtMs > READ_ONLY_MAX_AGE_MS) {
      await within(clearUserCacheLazy(openedAs.uid), 3000)
    }
    // Token vencido sem refresh confirmado pelo servidor: gravações bloqueadas até um token novo chegar. O que acabou de
    // vir do servidor vale, mesmo que o relógio adiantado do aparelho o dê por vencido. Sem sessão guardada ao abrir, ela
    // veio do login (retorno do link).
    if (openedWith && data.session && data.session.access_token !== renewed && !tokenIsFresh(data.session.access_token)) lockWrites()
    if (frozen) {
      enterReadOnly(frozen)
      setExpectedUser(frozen.uid)
      scheduleExpiry(frozen)
      startRecoveryWatch()
      if (!answer) {
        setReadOnlyChecking(navigator.onLine)
        void pending.then(() => undefined, () => undefined).then(() => { setReadOnlyChecking(false); return tryRecover() })
      }
    }
    // Uma inscrição só, mesmo com init repetido (HMR, testes).
    subscription?.unsubscribe()
    // A renovação aceita pelo servidor solta a trava sem depender do relógio do aparelho.
    const confirmed = (event: string, s: Session) =>
      event === 'TOKEN_REFRESHED' || (event !== 'INITIAL_SESSION' && tokenIsFresh(s.access_token))
    subscription = supabase.auth.onAuthStateChange((event, s) => {
      // Aba condenada: nenhum evento muda mais nada (nem o dono, nem a sessão em memória, nem uma segunda transição).
      if (isTabCondemned()) return
      const frozenNow = readOnlyIdentity.value
      // Modo só leitura: o mesmo usuário com sessão renovada não é troca de conta; quem recarrega é a recuperação.
      if (frozenNow && s && s.user.id === frozenNow.uid) {
        session.value = s
        if (confirmed(event, s)) unlockWrites()
        // Login pelo código nesta aba: quem abre a página nova é a tela dele, no destino guardado.
        if (!onCallbackPage()) setTimeout(() => void tryRecover(), 0)
        return
      }
      // Em modo só leitura o dono da tela é a identidade congelada: logout ou troca em outra aba também recarrega esta.
      const frozenUid = event === 'SIGNED_OUT' || event === 'SIGNED_IN' ? frozenNow?.uid ?? null : null
      const previous = session.value?.user.id ?? frozenUid
      const previousEmail = session.value?.user.email ?? (frozenUid ? frozenNow?.email ?? undefined : undefined)
      const nextId = s?.user.id ?? null
      const onCallback = onCallbackPage()
      let change = classifyIdentityChange(previous, nextId)
      // Aba sem ninguém que passa a ter usuário por login em outra aba: recarrega (não herda tela nem convite aberto).
      if (change === 'none' && !previous && nextId && !onCallback) change = 'switched'
      if (change === 'none') {
        session.value = s
        if (s && confirmed(event, s)) unlockWrites()
        if (!previous && s) setExpectedUser(s.user.id)
        return
      }
      // Transição: `session.value` fica como estava (a identidade anterior); o reload traz a nova.
      void handleIdentityChange(change, {
        ...identityDeps({ email: s?.user.email, previousEmail, previous }),
        saveResume: (path) => { if (previousEmail) saveNext(path, undefined, undefined, previousEmail) },
        ...(!previous && late?.uid === nextId ? { go: () => leavePage(late?.path ?? '/') } : {}),
      }, { intentional: false })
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

  async function signOut(opts: { keepNext?: boolean } = {}) {
    if (isTabCondemned()) return
    const uid = user.value?.id
    const wasReadOnly = readOnlyOffline.value
    // Antes de qualquer espera: tela oculta, fila congelada, destino apagado. Nada depende da rede daqui em diante.
    beginTransition(opts.keepNext === true)
    stopRecoveryWatch()
    try {
      // Telas com edição ainda fora da fila guardam o rascunho sob o dono antes do reload (só local, também sem rede).
      await within(runTransitionHooks(uid ?? null), 3000)
      if (wasReadOnly) {
        // Modo só leitura: sai na hora, só local (o supabase-js seguraria o "sair" por ~25 s com a renovação sem rede).
        // A revogação no servidor é descartada: o refresh token vale até expirar.
        dropStoredSession(uid)
        await within(clearAllCacheLazy(true), 3000)
      } else {
        // O cache de leitura sai com o usuário; a fila pendente fica e volta a ser enviada no próximo login dele.
        if (uid) await within(clearCacheOnSignOut(uid), 3000)
        await within(supabase.auth.signOut(), 4000)
        // Garante a saída local mesmo se a rede falhou ou demorou (com teto: não pode prender a saída).
        await within(supabase.auth.signOut({ scope: 'local' }), 3000)
        // Em qualquer modo: sessão guardada e cópia saem do aparelho.
        dropStoredSession(uid)
        await within(clearAllCacheLazy(true), 3000)
      }
      announceSignOut(uid)
    } finally {
      // Uma renovação que estava em curso pode ter gravado a sessão de novo durante a limpeza: sai outra vez, por último.
      dropStoredSession(uid)
      leavePage('/entrar')
    }
  }

  return { session, user, ready, init, sendMagicLink, signOut, readOnly: readOnlyOffline, tryRecover }
})
