import { describe, expect, it } from 'vitest'
import type { OutboxOp } from '@/features/offline/db'
import type { WbsRow } from './api'
import { PROGRESS_OP, STATUS_OP, withPending } from './pending'

const node = (over: Partial<WbsRow> = {}) => ({
  id: 'S', kind: 'service', measurement_method: 'percent', percent: 40, executed_qty: null, planned_qty: null,
  op_status: 'not_started', ...over,
}) as WbsRow
let seq = 0
const queued = (type: string, payload: unknown, status: OutboxOp['status'] = 'pending', target = 'S') => ({
  op_id: String(++seq).padStart(4, '0'), type, payload, status, target_id: target,
}) as OutboxOp

describe('withPending', () => {
  it('sem fila devolve o item como veio', () => {
    const n = node()
    expect(withPending(n, undefined)).toBe(n)
  })
  it('aplica o último progresso pendente e inicia o serviço', () => {
    const r = withPending(node(), [queued(PROGRESS_OP, { nodeId: 'S', percent: 60 }), queued(PROGRESS_OP, { nodeId: 'S', percent: 70 })])
    expect(r.percent).toBe(70)
    expect(r.op_status).toBe('in_progress')
  })
  it('status pendente muda a transição disponível; concluir leva a 100%', () => {
    expect(withPending(node(), [queued(STATUS_OP, { nodeId: 'S', to: 'in_progress', reason: null })]).op_status).toBe('in_progress')
    const done = withPending(node({ op_status: 'in_progress' }), [queued(STATUS_OP, { nodeId: 'S', to: 'finished', reason: null })])
    expect(done).toMatchObject({ op_status: 'finished', percent: 100 })
  })
  it('quantidade atualiza executado e percentual', () => {
    const r = withPending(node({ measurement_method: 'quantity', planned_qty: 200, executed_qty: 0, percent: 0 }),
      [queued(PROGRESS_OP, { nodeId: 'S', percent: null, executedQty: 50 })])
    expect(r).toMatchObject({ executed_qty: 50, percent: 25, op_status: 'in_progress' })
  })
  it('ignora envio com erro e envio de outro item', () => {
    const r = withPending(node(), [queued(PROGRESS_OP, { nodeId: 'S', percent: 90 }, 'error'),
      queued(PROGRESS_OP, { nodeId: 'X', percent: 90 }, 'pending', 'X')])
    expect(r.percent).toBe(40)
  })
})
