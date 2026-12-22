import { expect, it } from 'vitest'
import { loadMoreStable } from './paging'

// Lista do servidor, mais recente primeiro; a RPC devolve uma fatia por offset.
const server = (ids: string[], limit = 3) => (offset: number) =>
  Promise.resolve({ items: ids.slice(offset, offset + limit).map((id) => ({ id })), totalCount: ids.length })
const key = (item: { id: string }) => item.id

it('item publicado depois da primeira página não repete itens no "Carregar mais"', async () => {
  const current = ['e', 'd', 'c'].map((id) => ({ id }))
  const page = await loadMoreStable({ current, knownTotal: 5, key, fetchPage: server(['f', 'e', 'd', 'c', 'b', 'a']) })
  expect(page.items.map(key)).toEqual(['e', 'd', 'c', 'b', 'a'])
  expect(page.totalCount).toBe(6)
})

it('item retirado depois da primeira página não faz o "Carregar mais" pular itens', async () => {
  const current = ['e', 'd', 'c'].map((id) => ({ id }))
  const page = await loadMoreStable({ current, knownTotal: 5, key, fetchPage: server(['e', 'c', 'b', 'a']) })
  expect(page.items.map(key)).toEqual(['e', 'd', 'c', 'b', 'a'])
  expect(page.totalCount).toBe(4)
})
