import { db, type OutboxOp } from '@/features/offline/db'
import { registerHandler, submit } from '@/features/offline/sync'
import { saveDraft, type DraftInput } from './api'

export const RDO_DRAFT_OP = 'daily_report.upsert_draft'
export const RDO_ENTRY_OP = 'daily_report_entry.create'

function isRdoOp(op: OutboxOp) {
  return op.type === RDO_DRAFT_OP || op.type === RDO_ENTRY_OP
}

export function registerRdoHandlers() {
  const save = async (payload: unknown, op: OutboxOp) => {
    try {
      await saveDraft(payload as DraftInput, op.op_id)
    } catch (error) {
      // A revisão obsoleta é um conflito de edição. Repetir a mesma base não resolve.
      if (error && typeof error === 'object' && 'code' in error && error.code === '40001') {
        throw Object.assign(new Error('O RDO mudou no servidor. Abra a revisão atual antes de editar.'), { status: 409 })
      }
      throw error
    }
  }
  registerHandler(RDO_DRAFT_OP, save)
  registerHandler(RDO_ENTRY_OP, save)
}

export function queueDraft(input: DraftInput, onlyNewEntries: boolean) {
  return submit({
    type: onlyNewEntries ? RDO_ENTRY_OP : RDO_DRAFT_OP,
    org_id: input.orgId, project_id: input.projectId, target_id: input.id, payload: input,
    label: `RDO · ${input.date.split('-').reverse().join('/')}`,
  })
}

export function matchesRdo(op: OutboxOp, orgId: string, projectId: string, date: string) {
  return isRdoOp(op) && op.org_id === orgId && op.project_id === projectId && (op.payload as DraftInput).date === date
}

export async function pendingDraft(userId: string, orgId: string, projectId: string, date: string) {
  const ops = await db.outbox.where('[user_id+status]').equals([userId, 'pending'])
    .filter((op) => matchesRdo(op, orgId, projectId, date)).toArray()
  return ops.at(-1)?.payload as DraftInput | undefined
}
