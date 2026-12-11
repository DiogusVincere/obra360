// PWA (ADR-0016): registro do service worker, aviso de nova versão e recarga única para chunk velho.
import { ref } from 'vue'

/** Há versão nova instalada e esperando a pessoa tocar em "Atualizar". */
export const needRefresh = ref(false)

const RELOAD_KEY = 'pwa:preload-reload'
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null

export type UpdateDeps = {
  /** Itens ainda não enviados da pessoa atual (rejeita se não for possível contar). */
  countPending: () => Promise<number>
  confirm: (message: string) => boolean
  update: () => Promise<void>
}

export function pendingMessage(count: number): string {
  if (count === 1) return 'Há 1 item ainda não enviado. Ele continua guardado neste aparelho. Atualizar agora?'
  return `Há ${count} itens ainda não enviados. Eles continuam guardados neste aparelho. Atualizar agora?`
}

export const UNKNOWN_PENDING_MESSAGE = 'Não foi possível verificar os itens não enviados. '
  + 'Eles continuam guardados neste aparelho. Atualizar agora?'

/** Pergunta só quando há pendências (ou a contagem falha). Não bloqueia: a fila fica no IndexedDB. */
export async function requestUpdate(deps: UpdateDeps = defaultDeps()): Promise<boolean> {
  let message: string | null = null
  try {
    const count = await deps.countPending()
    if (count > 0) message = pendingMessage(count)
  } catch {
    message = UNKNOWN_PENDING_MESSAGE
  }
  if (message !== null && !deps.confirm(message)) return false
  await deps.update()
  return true
}

function defaultDeps(): UpdateDeps {
  return {
    countPending: countPendingOps,
    confirm: (m) => window.confirm(m),
    update: async () => { await applyUpdate?.(true) },
  }
}

/** Fila do usuário atual. O portal do cliente não tem fila e não abre o banco local; sem banco, não há pendência. */
async function countPendingOps(): Promise<number> {
  if (location.pathname.startsWith('/portal')) return 0
  const [{ supabase }, { pendingOpsCount }] = await Promise.all([import('@/services/supabase'), import('@/features/offline/lazy')])
  const uid = (await supabase.auth.getSession()).data.session?.user.id
  return uid ? pendingOpsCount(uid) : 0
}

/** Chunk que sumiu do servidor: recarrega uma vez por sessão; se repetir, deixa o erro aparecer. */
export function handlePreloadError(event: Event, storage: Storage = sessionStorage, reload: () => void = () => location.reload()) {
  try {
    if (storage.getItem(RELOAD_KEY)) return
    storage.setItem(RELOAD_KEY, '1')
  } catch {
    return
  }
  event.preventDefault()
  reload()
}

export function initPwa() {
  window.addEventListener('vite:preloadError', (e) => handlePreloadError(e))
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  void import('virtual:pwa-register').then(({ registerSW }) => {
    let registration: ServiceWorkerRegistration | undefined
    const check = () => { void registration?.update().catch(() => undefined) }
    applyUpdate = registerSW({
      onNeedRefresh() { needRefresh.value = true },
      onRegisteredSW(_url, r) { registration = r; check() },
    })
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
  })
}
