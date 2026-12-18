// Envios de campo da EAP pela fila offline (US-12). Os RPCs são idempotentes pelo op_id.
import { registerHandler } from '@/features/offline/sync'
import { changeStatus, updateProgress, type ProgressUpdate } from './api'
import { PROGRESS_OP, STATUS_OP, type StatusPayload } from './pending'

export { PROGRESS_OP, STATUS_OP, withPending, type StatusPayload } from './pending'

export function registerWbsHandlers() {
  registerHandler(PROGRESS_OP, async (payload, op, _isCurrent, signal) => {
    await updateProgress({ ...(payload as ProgressUpdate), clientEntryId: op.op_id, clientCreatedAt: op.created_at_device }, signal)
  })
  registerHandler(STATUS_OP, async (payload, op, _isCurrent, signal) => {
    const p = payload as StatusPayload
    await changeStatus(p.nodeId, p.to, p.reason ?? undefined, op.op_id, signal)
  })
}

