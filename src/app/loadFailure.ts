// Falha ao baixar o código de uma rota (chunk) depois de o app já ter aberto: sem tratamento, a tela ficaria sem o
// conteúdo da rota. Primeiro tenta uma recarga automática (no máximo uma por sessão, marcada em sessionStorage, para
// não virar laço); se repetir, mostra a mesma tela de falha da abertura ("Tentar de novo" recarrega).
// Nada aqui apaga a fila offline nem dados locais: só recarrega a página.
export const RELOAD_KEY = 'obra360:recarga-automatica'

/** Erro de download de módulo/chunk (mensagens de Chrome, Firefox, Safari e do preload do Vite). */
export function isLoadError(reason: unknown): boolean {
  const text = reason instanceof Error ? reason.message : String(reason ?? '')
  return /dynamically imported module|importing a module script failed|failed to fetch|unable to preload|error loading dynamically/i.test(text)
}

type Deps = {
  storage: Pick<Storage, 'getItem' | 'setItem'>
  reload: () => void
  /** Mostra a tela de falha (a de public/boot-guard.js). */
  show: () => void
}

/** Devolve true se recarregou sozinha; false se mostrou a tela de falha. */
export function handleLoadFailure({ storage, reload, show }: Deps): boolean {
  let first: boolean
  try {
    first = storage.getItem(RELOAD_KEY) === null
    if (first) storage.setItem(RELOAD_KEY, '1')
  } catch {
    // sessionStorage indisponível: sem como provar que é a primeira vez, não arrisca laço.
    first = false
  }
  if (first) {
    reload()
    return true
  }
  show()
  return false
}

type RouterLike = { onError: (handler: (error: unknown) => void) => unknown }

export function installLoadFailureHandlers(router: RouterLike, show: () => void) {
  const handle = () => handleLoadFailure({ storage: window.sessionStorage, reload: () => window.location.reload(), show })
  router.onError((error) => { if (isLoadError(error)) handle() })
  // O Vite dispara este evento quando o preload de um chunk falha.
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault()
    handle()
  })
}
