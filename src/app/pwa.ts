// PWA (ADR-0016): registro do service worker, aviso de nova versão e recarga única para chunk velho.
import { ref } from 'vue'

/** Há versão nova instalada e esperando a pessoa tocar em "Atualizar". */
export const needRefresh = ref(false)

const RELOAD_KEY = 'pwa:preload-reload'
/** Nova recarga automática só depois deste prazo (evita laço, mas não bloqueia a sessão inteira). */
export const RELOAD_TTL_MS = 5 * 60_000
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null
let initialized = false

export type PendingDeps = {
  /** Itens ainda não enviados neste aparelho (rejeita se não for possível contar). */
  countPending: () => Promise<number>
}

export function pendingMessage(count: number): string {
  if (count === 1) return 'Há 1 item ainda não enviado. Ele continua guardado neste aparelho. Atualizar agora?'
  return `Há ${count} itens ainda não enviados. Eles continuam guardados neste aparelho. Atualizar agora?`
}

export const UNKNOWN_PENDING_MESSAGE = 'Não foi possível verificar os itens não enviados. '
  + 'Eles continuam guardados neste aparelho. Atualizar agora?'

/** Pergunta a mostrar antes de atualizar: null quando não há pendências. Não bloqueia: a fila fica no IndexedDB. */
export async function pendingPrompt(deps: PendingDeps = { countPending: countPendingOps }): Promise<string | null> {
  try {
    const count = await deps.countPending()
    return count > 0 ? pendingMessage(count) : null
  } catch {
    return UNKNOWN_PENDING_MESSAGE
  }
}

/** Ativa a versão nova e recarrega. */
export async function performUpdate(): Promise<void> {
  await applyUpdate?.(true)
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
 * Pendências no aparelho. Com sessão: as da pessoa atual; sem sessão: a fila inteira (de todas as pessoas),
 * nunca 0 por falta de sessão. Sem banco (ou no portal sem como saber), 0 sem criar o banco.
 */
export async function countPendingOps(deps: CountDeps = realCountDeps()): Promise<number> {
  const exists = await deps.dbExists()
  if (exists === false) return 0
  if (exists === 'unknown' && deps.isPortal()) return 0
  const uid = await deps.userId()
  return uid ? deps.countByUser(uid) : deps.countAll()
}

/** Chunk que sumiu do servidor: recarrega uma vez por janela de TTL; offline ou repetido, deixa o erro aparecer. */
export function handlePreloadError(
  event: Event,
  storage: Storage = sessionStorage,
  reload: () => void = () => location.reload(),
  now: number = Date.now(),
  online: boolean = typeof navigator === 'undefined' || navigator.onLine !== false,
) {
  if (!online) return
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
}
