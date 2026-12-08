// Envios de campo da EAP na fila do aparelho: tipos e projeção local (sem acesso à rede).
import type { OutboxOp } from '@/features/offline/db'
import type { OpStatus, ProgressUpdate, WbsRow } from './api'

export const PROGRESS_OP = 'progress_entry.create'
export const STATUS_OP = 'service.status_change'

export type StatusPayload = { nodeId: string; to: OpStatus; reason: string | null }

/**
 * Item como ficará depois dos envios ainda na fila (ADR-0002/0003), na ordem de criação. Validações da tela
 * (redução, transições) usam este valor: sem ele, um segundo lançamento offline compara com o dado antigo.
 * Repete as regras do banco: progresso > 0 inicia o serviço; concluir leva a 100%.
 */
export function withPending(node: WbsRow, ops: readonly OutboxOp[] | undefined): WbsRow {
  const queued = (ops ?? []).filter((o) => o.status === 'pending' && o.target_id === node.id)
  if (!queued.length) return node
  const n = { ...node }
  for (const o of queued) {
    if (o.type === PROGRESS_OP) {
      const p = o.payload as ProgressUpdate
      if (p.percent != null) n.percent = p.percent
      if (p.executedQty != null) {
        n.executed_qty = p.executedQty
        if (n.planned_qty) n.percent = Math.min(100, (p.executedQty / n.planned_qty) * 100)
      }
      if (n.op_status === 'not_started' && Number(n.percent ?? 0) > 0) n.op_status = 'in_progress'
    } else if (o.type === STATUS_OP) {
      const p = o.payload as StatusPayload
      n.op_status = p.to
      if (p.to === 'finished') n.percent = 100
    }
  }
  return n
}
