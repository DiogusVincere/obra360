import { beforeEach, describe, expect, it, vi } from 'vitest'

// Banco de mentira que corta em 1000 linhas por consulta, como a API, e respeita range().
const state = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], ranges: [] as Array<[number, number]> }))
vi.mock('@/services/supabase', () => {
  const query = () => {
    let span: [number, number] = [0, 999]
    const chain: Record<string, unknown> = {}
    for (const method of ['select', 'eq', 'order', 'retry', 'abortSignal']) chain[method] = () => chain
    chain.range = (from: number, to: number) => { span = [from, Math.min(to, from + 999)]; state.ranges.push([from, to]); return chain }
    chain.then = (ok: (value: unknown) => unknown) =>
      Promise.resolve({ data: state.rows.slice(span[0], span[1] + 1), error: null }).then(ok)
    return chain
  }
  return { supabase: { from: () => query(), rpc: () => query() } }
})

import { getProgress, listWbs } from './api'

beforeEach(() => { state.ranges.length = 0 })

describe('listas da EAP passam de 1000 linhas', () => {
  it('listWbs traz os 2500 nós', async () => {
    state.rows = Array.from({ length: 2500 }, (_, i) => ({ id: String(i) }))
    expect(await listWbs('org', 'obra')).toHaveLength(2500)
    expect(state.ranges).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })
  it('getProgress acha o total da obra mesmo na última página', async () => {
    const nodes = Array.from({ length: 1500 }, (_, i) => ({ node_id: `n${i}`, physical: 10, validated: 5, weights_defaulted: false }))
    state.rows = [...nodes, { node_id: null, physical: '42.5', validated: '21', weights_defaulted: true }]
    const progress = await getProgress('org', 'obra')
    expect(progress.byNode.size).toBe(1500)
    expect(progress.project).toEqual({ physical: 42.5, validated: 21, weightsDefaulted: true })
  })
})
