import { expect, it } from 'vitest'
import { loadMoreStable, readFromStart } from './paging'

// Lista do servidor, mais recente primeiro; a RPC devolve uma fatia por offset.
const server = (ids: string[], limit = 3) => (offset: number) =>
  Promise.resolve({ items: ids.slice(offset, offset + limit).map((id) => ({ id })), totalCount: ids.length })
const key = (item: { id: string }) => item.id

it('item publicado depois da primeira página não repete itens no "Carregar mais"', async () => {
  const current = ['e', 'd', 'c'].map((id) => ({ id }))
  const page = await loadMoreStable({ current, knownTotal: 5, pageSize: 3, key, fetchPage: server(['f', 'e', 'd', 'c', 'b', 'a']) })
  expect(page.items.map(key)).toEqual(['e', 'd', 'c', 'b', 'a'])
  expect(page.totalCount).toBe(6)
})

it('item retirado depois da primeira página não faz o "Carregar mais" pular itens e sai da tela', async () => {
  const current = ['e', 'd', 'c'].map((id) => ({ id }))
  const page = await loadMoreStable({ current, knownTotal: 5, pageSize: 3, key, fetchPage: server(['e', 'c', 'b', 'a']) })
  expect(page.items.map(key)).toEqual(['e', 'c', 'b', 'a'])
  expect(page.totalCount).toBe(4)
})

it('48 de 51 na tela e 4 retiradas do início: mostra as 47 que restam', async () => {
  const all = Array.from({ length: 51 }, (_, n) => `f${String(n).padStart(2, '0')}`)
  const left = all.slice(4)
  const page = await loadMoreStable({ current: all.slice(0, 48).map((id) => ({ id })), knownTotal: 51, pageSize: 24, key,
    fetchPage: server(left, 24) })
  expect(page.items.map(key)).toEqual(left)
})

it('48 na tela e 50 retiradas do fim: a lista não encolhe e avança', async () => {
  const all = Array.from({ length: 100 }, (_, n) => `f${String(n).padStart(2, '0')}`)
  const left = all.slice(0, 50)
  const page = await loadMoreStable({ current: all.slice(0, 48).map((id) => ({ id })), knownTotal: 100, pageSize: 24, key,
    fetchPage: server(left, 24) })
  expect(page.items.map(key)).toEqual(left)
  expect(page.totalCount).toBe(50)
})

it('itens retirados do início: os cliques seguintes continuam sem pular nenhum', async () => {
  // 100 fotos, 24 na tela; a equipe retira as 4 primeiras. Dois cliques devem mostrar as 48 primeiras que restaram.
  const all = Array.from({ length: 100 }, (_, n) => `f${String(n).padStart(3, '0')}`)
  const left = all.slice(4)
  const fetchPage = server(left, 24)
  let page = await loadMoreStable({ current: all.slice(0, 24).map((id) => ({ id })), knownTotal: 100, pageSize: 24, key, fetchPage })
  page = await loadMoreStable({ current: page.items, knownTotal: page.totalCount, pageSize: 24, key, fetchPage })
  expect(page.items.map(key)).toEqual(left.slice(0, page.items.length))
  expect(page.items.length).toBeGreaterThanOrEqual(48)
})

it('reconstrução que termina numa página vazia guarda o total e o hiddenCount da última página com itens', async () => {
  // Como a RPC: página vazia não traz linha, então total e hiddenCount viriam zerados.
  const ids = ['f', 'e', 'd', 'c', 'b', 'a']
  const fetchPage = (offset: number) => {
    const items = ids.slice(offset, offset + 3).map((id) => ({ id }))
    return Promise.resolve(items.length ? { items, totalCount: ids.length, hiddenCount: 2 } : { items, totalCount: 0, hiddenCount: 0 })
  }
  const current = ['f', 'e', 'd', 'c', 'b', 'a'].map((id) => ({ id }))
  const page = await loadMoreStable({ current, knownTotal: 7, pageSize: 3, key, fetchPage })
  expect(page.items.map(key)).toEqual(ids)
  expect(page.totalCount).toBe(6)
  expect(page.hiddenCount).toBe(2)
})

it('releitura do início cobre a quantidade pedida, página a página', async () => {
  const ids = Array.from({ length: 10 }, (_, i) => `i${i}`)
  const page = await readFromStart({ target: 7, pageSize: 3, key, fetchPage: server(ids) })
  expect(page.items.map(key)).toEqual(ids.slice(0, 9))
  expect(page.totalCount).toBe(10)
})
