// PWA (ADR-0016): registro do service worker, aviso de nova versão e recarga única para chunk velho.
import { ref } from 'vue'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'

/** Há versão nova instalada e esperando a pessoa tocar em "Atualizar". */
export const needRefresh = ref(false)
/** Outra aba ativou a versão nova, mas esta tem edição não salva: espera a pessoa salvar e tocar em "Recarregar". */
export const reloadBlocked = ref(false)
/** Esta aba pediu a atualização (a recarga dela é esperada). */
let updateRequested = false

const RELOAD_KEY = 'pwa:preload-reload'
/** Nova recarga automática só depois deste prazo (evita laço, mas não bloqueia a sessão inteira). */
export const RELOAD_TTL_MS = 5 * 60_000
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null
let initialized = false

export type PendingDeps = {
  /** Itens ainda não enviados neste aparelho (rejeita se não for possível contar); 'sem-sessao' esconde a contagem. */
  countPending: () => Promise<PendingCount>
  unsaved?: () => boolean
}
export type PendingCount = number | 'sem-sessao'

export function pendingMessage(count: number): string {
  if (count === 1) return 'Há 1 item ainda não enviado. Ele continua guardado neste aparelho. Atualizar agora?'
  return `Há ${count} itens ainda não enviados. Eles continuam guardados neste aparelho. Atualizar agora?`
}

export const UNKNOWN_PENDING_MESSAGE = 'Não foi possível verificar os itens não enviados. '
  + 'Eles continuam guardados neste aparelho. Atualizar agora?'
/** Sem sessão: não revela quantos itens de outras contas há no aparelho. */
export const NO_SESSION_PENDING_MESSAGE = 'Pode haver itens ainda não enviados neste aparelho. '
  + 'Eles continuam guardados. Atualizar agora?'
export const UNSAVED_EDITS_MESSAGE = 'Há alterações nesta tela que ainda não foram salvas e serão perdidas. Atualizar agora?'

/** Pergunta a mostrar antes de atualizar: null quando não há pendências. Não bloqueia: a fila fica no IndexedDB. */
export async function pendingPrompt(deps: PendingDeps = { countPending: countPendingOps }): Promise<string | null> {
  if ((deps.unsaved ?? hasUnsavedEdits)()) return UNSAVED_EDITS_MESSAGE
  try {
    const count = await deps.countPending()
    if (count === 'sem-sessao') return NO_SESSION_PENDING_MESSAGE
    return count > 0 ? pendingMessage(count) : null
  } catch {
    return UNKNOWN_PENDING_MESSAGE
  }
}

/** Ativa a versão nova e recarrega. */
export async function performUpdate(): Promise<void> {
  updateRequested = true
  try {
    await applyUpdate?.(true)
  } catch (err) {
    updateRequested = false
    throw err
  }
}

/**
 * A versão nova assumiu o controle (evento "controlling", em TODAS as abas abertas). Recarrega a aba que pediu a
 * atualização e as abas sem edição aberta (o precache antigo foi apagado: ficar na versão velha quebraria a próxima
 * tela). Aba com edição não salva não recarrega: mostra o aviso e espera a pessoa salvar.
 */
export function handleNeedReload(reload: () => void = () => location.reload(), unsaved: () => boolean = hasUnsavedEdits) {
  if (updateRequested || !unsaved()) {
    reload()
    return
  }
  needRefresh.value = false
  reloadBlocked.value = true
}

export type CountDeps = {
  dbExists: () => Promise<boolean | 'unknown'>
  isPortal: () => boolean
  userId: () => Promise<string | null | undefined>
  countAll: () => Promise<number>
  countByUser: (uid: string) => Promise<number>
}

function realCountDeps(): CountDeps {
  return {
    // rawDb não importa o Dexie: conferir se o banco existe não pode baixá-lo (PERF-02a).
    dbExists: async () => (await import('@/features/offline/rawDb')).offlineDbExists(),
    isPortal: () => /^\/portal(\/|$)/.test(location.pathname),
    userId: async () => (await (await import('@/services/supabase')).supabase.auth.getSession()).data.session?.user.id,
    countAll: async () => (await import('@/features/offline/db')).db.outbox.count(),
    countByUser: async (uid) => (await import('@/features/offline/lazy')).pendingOpsCount(uid),
  }
}

/**
 * Pendências no aparelho. Com sessão: as da pessoa atual; sem sessão: 'sem-sessao' se a fila tiver algo (de
 * qualquer conta; a contagem não é mostrada), nunca 0 por falta de sessão. Sem banco (ou no portal sem como saber),
 * 0 sem criar o banco.
 */
export async function countPendingOps(deps: CountDeps = realCountDeps()): Promise<PendingCount> {
  const exists = await deps.dbExists()
  if (exists === false) return 0
  if (exists === 'unknown' && deps.isPortal()) return 0
  const uid = await deps.userId()
  if (uid) return deps.countByUser(uid)
  return (await deps.countAll()) > 0 ? 'sem-sessao' : 0
}

/** Chunk que sumiu do servidor: recarrega uma vez por janela de TTL; offline ou repetido, deixa o erro aparecer. */
export function handlePreloadError(
  event: Event,
  storage: Storage = sessionStorage,
  reload: () => void = () => location.reload(),
  now: number = Date.now(),
  online: boolean = typeof navigator === 'undefined' || navigator.onLine !== false,
  unsaved: () => boolean = hasUnsavedEdits,
) {
  // Sem rede ou com edição aberta: não recarrega (deixa o erro aparecer; a recarga apagaria o que foi digitado).
  if (!online || unsaved()) return
  try {
    const last = Number(storage.getItem(RELOAD_KEY))
    if (last && now - last < RELOAD_TTL_MS) return
    storage.setItem(RELOAD_KEY, String(now))
  } catch {
    return
  }
  event.preventDefault()
  reload()
}

/** Idempotente: chamar mais de uma vez não registra outro listener nem outro service worker. */
export function initPwa() {
  if (initialized) return
  initialized = true
  window.addEventListener('vite:preloadError', (e) => handlePreloadError(e))
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  // 1ª instalação (nenhum SW controla a página): o registro espera a 1ª tela, porque o precache (~1 MB) disputava o
  // 4G lento com os dados e os chunks da EAP e atrasava o botão de foto (7,21 s contra 5,62 s sem o SW, ensaio #31).
  // Com SW já instalado, o precache existe e o registro só confere a versão: imediato, para o aviso de versão nova
  // aparecer logo. O listener acima continua ligado desde já.
  const schedule = navigator.serviceWorker.controller ? (run: () => void) => run() : afterFirstScreen
  schedule(() => void import('virtual:pwa-register').then(({ registerSW }) => {
    let registration: ServiceWorkerRegistration | undefined
    const check = () => { void registration?.update().catch(() => undefined) }
    applyUpdate = registerSW({
      onNeedRefresh() { needRefresh.value = true },
      onNeedReload() { handleNeedReload() },
      onRegisteredSW(_url, r) { registration = r; check() },
      // Na 1ª instalação a espera pelo "load" já aconteceu em afterFirstScreen; com SW instalado, não precisa.
      immediate: true,
    })
    // Antes do registro terminar, registration fica indefinido e a checagem não faz nada.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
  }))
}

/** Folga depois do "load" para a 1ª tela buscar dados e chunks antes do precache começar. */
export const REGISTER_DELAY_MS = 5_000

/** Roda depois do "load", da folga e de um momento ocioso (no máximo 5 s a mais). */
export function afterFirstScreen(run: () => void, win: Window = window) {
  const idle = () => {
    if ('requestIdleCallback' in win) win.requestIdleCallback(() => run(), { timeout: 5_000 })
    else run()
  }
  const wait = () => { win.setTimeout(idle, REGISTER_DELAY_MS) }
  if (win.document.readyState === 'complete') wait()
  else win.addEventListener('load', wait, { once: true })
}

/** Somente para testes. */
export function resetPwaForTests() {
  initialized = false
  applyUpdate = null
  needRefresh.value = false
  reloadBlocked.value = false
  updateRequested = false
}
