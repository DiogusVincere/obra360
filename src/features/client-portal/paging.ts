export interface Page<T> {
  items: T[]
  totalCount: number
}

/**
 * Lê do início, página a página, até cobrir `target` itens ou a lista acabar, sem repetir chave. A RPC não devolve linha
 * (nem total, nem hiddenCount) numa página vazia: os campos da página vêm da última com itens.
 * shortcut: item retirado entre duas leituras desloca as seguintes e um item pode faltar até a próxima atualização;
 * trocar por cursor (data + id) quando a RPC aceitar.
 */
export async function readFromStart<P extends Page<unknown>>(input: {
  target: number
  pageSize: number
  key: (item: P['items'][number]) => string
  fetchPage: (offset: number) => Promise<P>
}): Promise<P> {
  const { target, pageSize, key, fetchPage } = input
  const seen = new Set<string>()
  let items: P['items'] = []
  let read = 0
  let page: P
  let last: P | null = null
  do {
    page = await fetchPage(read)
    read += page.items.length
    if (page.items.length) last = page
    items = [...items, ...page.items.filter((item) => !seen.has(key(item)) && seen.add(key(item)))]
  } while (page.items.length >= pageSize && items.length < target)
  return { ...(last ?? page), items }
}

/**
 * "Carregar mais" sobre as RPCs do portal, que paginam por offset. Item publicado depois da primeira página empurra a
 * lista e repetiria itens: eles são descartados pela chave. Item retirado puxa a lista e pularia itens: quando o total
 * cai, a lista é refeita do início até cobrir o que estava na tela e mais uma página (o item retirado sai da tela). Os
 * retirados podem estar fora da tela: o alvo não desconta o total retirado, para a lista nunca encolher abaixo do que resta.
 * shortcut: publicar e retirar entre dois cliques se compensam no total; trocar por cursor (data + id) quando a RPC aceitar.
 */
export async function loadMoreStable<T, P extends Page<T>>(input: {
  current: T[]
  knownTotal: number
  pageSize: number
  key: (item: T) => string
  fetchPage: (offset: number) => Promise<P>
}): Promise<P> {
  const { current, knownTotal, pageSize, key, fetchPage } = input
  const page = await fetchPage(current.length)
  // Página vazia vem com total 0: com itens ainda esperados, também é retirada (a lista encolheu antes do offset).
  const removed = knownTotal - page.totalCount
  if (removed > 0) {
    // Os itens na tela não dizem quais saíram: o deslocamento só volta a valer com a lista lida de novo.
    return readFromStart({ target: current.length + pageSize, pageSize, key, fetchPage })
  }
  const seen = new Set<string>()
  const merged = [...current, ...page.items].filter((item) => !seen.has(key(item)) && seen.add(key(item)))
  // Os outros campos da página (ex.: hiddenCount da galeria) vêm da última resposta.
  return { ...page, items: merged }
}
