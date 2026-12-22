export interface Page<T> {
  items: T[]
  totalCount: number
}

/**
 * "Carregar mais" sobre as RPCs do portal, que paginam por offset. Item publicado depois da primeira página empurra a
 * lista e repetiria itens: eles são descartados pela chave. Item retirado puxa a lista e pularia itens: quando o total
 * cai, a página é pedida de novo, recuada pela diferença.
 * shortcut: publicar e retirar entre dois cliques se compensam no total; trocar por cursor (data + id) quando a RPC aceitar.
 */
export async function loadMoreStable<T, P extends Page<T>>(input: {
  current: T[]
  knownTotal: number
  key: (item: T) => string
  fetchPage: (offset: number) => Promise<P>
}): Promise<P> {
  const { current, knownTotal, key, fetchPage } = input
  let page = await fetchPage(current.length)
  const removed = knownTotal - page.totalCount
  if (removed > 0) page = await fetchPage(Math.max(0, current.length - removed))
  const seen = new Set(current.map(key))
  const fresh = page.items.filter((item) => !seen.has(key(item)))
  // Os outros campos da página (ex.: hiddenCount da galeria) vêm da última resposta.
  return { ...page, items: [...current, ...fresh] }
}
