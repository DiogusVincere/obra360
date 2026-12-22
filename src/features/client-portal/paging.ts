export interface Page<T> {
  items: T[]
  totalCount: number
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
  let page = await fetchPage(current.length)
  let items = current
  const removed = knownTotal - page.totalCount
  if (removed > 0) {
    // Os itens na tela não dizem quais saíram: o deslocamento só volta a valer com a lista lida de novo.
    items = []
    const target = current.length + pageSize
    do {
      page = await fetchPage(items.length)
      items = [...items, ...page.items]
    } while (page.items.length >= pageSize && items.length < target)
  }
  const seen = new Set<string>()
  const merged = [...items, ...(removed > 0 ? [] : page.items)].filter((item) => !seen.has(key(item)) && seen.add(key(item)))
  // Os outros campos da página (ex.: hiddenCount da galeria) vêm da última resposta.
  return { ...page, items: merged }
}
