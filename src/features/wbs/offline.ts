// Envios de campo da EAP pela fila offline (US-12). Os RPCs são idempotentes pelo op_id.
import { registerHandler } from '@/features/offline/sync'
import { changeStatus, updateProgress, type OpStatus, type ProgressUpdate } from './api'

export const PROGRESS_OP = 'progress_entry.create'
export const STATUS_OP = 'service.status_change'

export type StatusPayload = { nodeId: string; to: OpStatus; reason: string | null }

export function registerWbsHandlers() {
  registerHandler(PROGRESS_OP, async (payload, op) => {
    await updateProgress({ ...(payload as ProgressUpdate), clientEntryId: op.op_id, clientCreatedAt: op.created_at_device })
  })
  registerHandler(STATUS_OP, async (payload, op) => {
    const p = payload as StatusPayload
    await changeStatus(p.nodeId, p.to, p.reason ?? undefined, op.op_id)
  })
}
