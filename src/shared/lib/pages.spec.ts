import { describe, expect, it } from 'vitest'
import { readAllPages } from './pages'

const rows = (n: number) => Array.from({ length: n }, (_, i) => i)
const source = (all: number[]) => (from: number, to: number) =>
  Promise.resolve({ data: all.slice(from, to + 1), error: null })

describe('readAllPages', () => {
  it('lê mais de uma página e mantém a ordem', async () => {
    expect(await readAllPages(source(rows(2500)), undefined, 1000)).toEqual(rows(2500))
  })
  it('para quando a última página vem cheia e a seguinte vazia', async () => {
    expect(await readAllPages(source(rows(2000)), undefined, 1000)).toHaveLength(2000)
  })
  it('propaga o erro de qualquer página', async () => {
    const boom = new Error('rede')
    const fetchPage = (from: number) => Promise.resolve(from === 0
      ? { data: rows(1000), error: null } : { data: null, error: boom })
    await expect(readAllPages(fetchPage, undefined, 1000)).rejects.toBe(boom)
  })
  it('respeita o sinal entre as páginas', async () => {
    const abort = new AbortController()
    const fetchPage = (from: number, to: number) => {
      abort.abort(new Error('saiu'))
      return source(rows(5000))(from, to)
    }
    await expect(readAllPages(fetchPage, abort.signal, 1000)).rejects.toThrow('saiu')
  })
})
