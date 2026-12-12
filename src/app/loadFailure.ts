// Falha ao baixar o código de uma rota (chunk) depois de o Vue montar.
// - Já há uma tela aberta: ela fica como está (com o que foi digitado) e um aviso orienta a pessoa. Nunca recarrega nem
//   desmonta sozinho: sem rede, a recarga trocaria o app pela página de erro do navegador; com rede, apagaria o que não
//   foi salvo. Por isso não é preciso saber aqui se há edição aberta.
// - Primeira rota da abertura (nada na tela): com rede, uma recarga automática por sessão; sem rede ou se repetir, a tela
//   de falha de public/boot-guard.js.
// Nada aqui apaga a fila offline nem dados locais.
import { ref } from 'vue'

export const RELOAD_KEY = 'obra360:recarga-automatica'

/** Aviso de rota que não baixou, com a tela atual mantida. `id` muda a cada falha, para o aviso ser anunciado de novo. */
export const loadNotice = ref<{ id: number; online: boolean } | null>(null)

/** Erro de download de módulo/chunk (mensagens de Chrome, Firefox, Safari e do preload do Vite; HTML no lugar do chunk, no Safari). */
export function isLoadError(reason: unknown): boolean {
  const text = reason instanceof Error ? reason.message : String(reason ?? '')
  return /dynamically imported module|importing a module script failed|unable to preload|error loading dynamically|not a valid javascript mime type/i.test(text)
}

type Deps = {
  storage: () => Pick<Storage, 'getItem' | 'setItem'>
  online: () => boolean
  reload: () => void
  /** Mostra a tela de falha (a de public/boot-guard.js). */
  show: () => void
}

/** Primeira rota da abertura: recarrega uma vez por sessão; sem rede ou se repetir, mostra a tela de falha. */
export function handleFirstRouteFailure({ storage, online, reload, show }: Deps) {
  if (online()) {
    try {
      const store = storage()
      if (store.getItem(RELOAD_KEY) === null) {
        store.setItem(RELOAD_KEY, '1')
        reload()
        return
      }
    } catch { /* sessionStorage indisponível: sem como provar que é a primeira vez, não arrisca laço */ }
  }
  show()
}

type RouteLike = { matched: readonly unknown[] }
type RouterLike = {
  onError: (handler: (error: unknown, to: RouteLike, from: RouteLike) => void) => unknown
  afterEach: (handler: (to: RouteLike, from: RouteLike, failure?: unknown) => void) => unknown
}

const browser = {
  storage: () => window.sessionStorage,
  online: () => navigator.onLine,
  reload: () => window.location.reload(),
}

export function installLoadFailureHandlers(router: RouterLike, show: () => void, deps: Omit<Deps, 'show'> = browser) {
  // Só falha de rota. Não usar o evento vite:preloadError: ele dispara em todo import() que falha, antes do .catch de
  // quem chamou, e trataria como falha de tela uma fonte ou um chunk opcional que já tem plano B.
  router.onError((error, _to, from) => {
    if (!isLoadError(error)) return
    if (from.matched.length) loadNotice.value = { id: (loadNotice.value?.id ?? 0) + 1, online: deps.online() }
    else handleFirstRouteFailure({ ...deps, show })
  })
  router.afterEach((_to, _from, failure) => { if (!failure) loadNotice.value = null })
}
