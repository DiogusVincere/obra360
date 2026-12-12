// Falha ao baixar o código de uma rota (chunk) depois de o Vue montar.
// - Já há uma tela aberta: ela fica como está (com o que foi digitado) e um aviso orienta a pessoa. Nunca recarrega nem
//   desmonta sozinho: sem rede, a recarga trocaria o app pela página de erro do navegador; com rede, apagaria o que não
//   foi salvo. Por isso não é preciso saber aqui se há edição aberta.
// - Primeira rota da abertura (nada na tela): qualquer erro leva à tela de falha de public/boot-guard.js. Antes dela, se o
//   erro for de download e houver rede, uma recarga automática por sessão.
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
  /** Mostra a tela de falha; 'download' ou o próprio erro definem o código para o suporte. */
  show: (reason: unknown) => void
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
  show('download')
}

/** Tela de falha depois do mount. Sem o boot-guard.js (que também pode não ter baixado), um texto simples: nunca a página vazia. */
export function showBootFailure(unmount: () => void, reason: unknown, root = document.getElementById('app')) {
  const render = (window as unknown as { __obra360BootFailure?: (reason: unknown) => void }).__obra360BootFailure
  unmount()
  if (render) render(reason)
  else if (root) root.textContent = 'Não foi possível abrir o app. Confira a conexão e recarregue a página.'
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

export function installLoadFailureHandlers(router: RouterLike, show: Deps['show'], deps: Omit<Deps, 'show'> = browser) {
  // Só falha de rota. Não usar o evento vite:preloadError: ele dispara em todo import() que falha, antes do .catch de
  // quem chamou, e trataria como falha de tela uma fonte ou um chunk opcional que já tem plano B.
  router.onError((error, _to, from) => {
    const download = isLoadError(error)
    if (from.matched.length) {
      if (download) loadNotice.value = { id: (loadNotice.value?.id ?? 0) + 1, online: deps.online() }
    } else if (download) handleFirstRouteFailure({ ...deps, show })
    else show(error)
  })
  router.afterEach((_to, _from, failure) => { if (!failure) loadNotice.value = null })
  // O aviso acompanha a rede: quando ela volta, a orientação muda e aparece "Recarregar a página" (o navegador pode
  // guardar a falha do import e só abrir a tela depois de recarregar).
  const follow = () => { if (loadNotice.value) loadNotice.value = { ...loadNotice.value, online: deps.online() } }
  window.addEventListener('online', follow)
  window.addEventListener('offline', follow)
}
