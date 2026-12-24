// Regras puras da qualidade (módulo 7a). Espelham as RPCs para orientar a tela; quem decide é o banco.
import type { Database, Json } from '@/shared/types/database'

type Enums = Database['public']['Enums']
export type InspectionStatus = Enums['inspection_status']
export type Answer = Enums['inspection_answer']
export type NcStatus = Enums['nc_status']
export type NcSeverity = Enums['nc_severity']
export type NcOrigin = Enums['nc_origin']
export type QualityStatus = Enums['service_quality_status']
export type WbsNodeKind = Enums['wbs_node_kind']

export const LGPD_FIELD_HINT = 'Evite nomes e dados pessoais de trabalhadores.'

export const inspectionLabels: Record<InspectionStatus, string> = {
  draft: 'Em preenchimento', approved: 'Aprovada', rejected: 'Reprovada', discarded: 'Descartada',
}
export const answerLabels: Record<Answer, string> = {
  conforming: 'Conforme', non_conforming: 'Não conforme', not_applicable: 'Não se aplica',
}
export const ncLabels: Record<NcStatus, string> = {
  open: 'Aberta', analysis: 'Em análise', correcting: 'Em correção', awaiting_reinspection: 'Aguardando reinspeção',
  resolved: 'Resolvida', closed: 'Encerrada', cancelled: 'Cancelada',
}
export const severityLabels: Record<NcSeverity, string> = { low: 'Baixa', medium: 'Média', high: 'Alta', critical: 'Crítica' }
export const originLabels: Record<NcOrigin, string> = {
  fvs: 'FVS reprovada', inspection_visit: 'Vistoria', client: 'Apontada pelo cliente', other: 'Outra',
}
export const qualityLabels: Record<QualityStatus, string> = {
  not_applicable: 'Sem inspeção', awaiting_inspection: 'Aguardando inspeção', approved: 'Aprovado na FVS',
  rejected: 'Reprovado na FVS', in_correction: 'Em correção', awaiting_reinspection: 'Aguardando reinspeção',
}

export type NcStep = { to: NcStatus; label: string; needsReason: boolean }

/**
 * Próximos passos da NC para quem está na tela. Gestor (admin/engenheiro) faz todos; equipe de campo só
 * leva à correção e pede reinspeção. Voltar, encerrar e cancelar exigem motivo.
 */
export function ncSteps(
  from: NcStatus,
  who: { manager: boolean; field: boolean },
  options?: { canReturnToCorrection?: boolean },
): NcStep[] {
  const forward: Partial<Record<NcStatus, NcStatus>> = {
    open: 'analysis', analysis: 'correcting', correcting: 'awaiting_reinspection',
    awaiting_reinspection: 'resolved', resolved: 'closed',
  }
  const steps: NcStep[] = []
  const next = forward[from]
  const fieldStep = (from === 'analysis' && next === 'correcting') || (from === 'correcting' && next === 'awaiting_reinspection')
  if (next && (who.manager || (who.field && fieldStep))) {
    const label = next === 'closed' ? 'Encerrar' : next === 'resolved' ? 'Marcar resolvida' : `Passar para "${ncLabels[next]}"`
    steps.push({ to: next, label, needsReason: next === 'closed' })
  }
  if (who.manager && from === 'awaiting_reinspection' && options?.canReturnToCorrection !== false) {
    steps.push({ to: 'correcting', label: 'Voltar para correção', needsReason: true })
  }
  // Resolvida por engano também se cancela (com motivo): o banco aceita qualquer status que não seja encerrada ou cancelada.
  if (who.manager && !['closed', 'cancelled'].includes(from)) {
    steps.push({ to: 'cancelled', label: 'Cancelar NC', needsReason: true })
  }
  return steps
}

export type NcReinspectionLike = { origin: NcOrigin; wbs_node_id: string | null; inspection_id: string | null }
export type InspectionResultLike = { id: string; wbs_node_id: string; status: InspectionStatus; attempt: number }

/**
 * Há FVS aprovada do mesmo serviço em tentativa posterior à FVS que abriu a NC. Espelha change_nonconformity_status,
 * que compara a tentativa (não o horário).
 */
export function hasApprovedInspectionAfterNc(
  nc: NcReinspectionLike,
  inspections: readonly InspectionResultLike[],
): boolean {
  if (nc.origin !== 'fvs' || !nc.wbs_node_id || !nc.inspection_id) return false
  const origin = inspections.find((i) => i.id === nc.inspection_id)
  if (!origin) return false
  return inspections.some((i) =>
    i.wbs_node_id === nc.wbs_node_id && i.status === 'approved' && i.attempt > origin.attempt)
}

export type FvsNcLike = { id: string; title: string; origin: NcOrigin; wbs_node_id: string | null; status: NcStatus }

/** NCs de origem FVS vinculadas ao serviço que seguem em aberto/em tramitação. */
export function linkedFvsNcs<T extends FvsNcLike>(ncs: readonly T[], nodeId: string): T[] {
  return ncs.filter((nc) => nc.origin === 'fvs' && nc.wbs_node_id === nodeId && !['closed', 'cancelled'].includes(nc.status))
}

/** NCs de origem FVS do serviço que ainda não chegaram a "Aguardando reinspeção" e impedem aprovar a FVS. */
export function blockingFvsNcs<T extends FvsNcLike>(ncs: readonly T[], nodeId: string): T[] {
  return ncs.filter((nc) =>
    nc.origin === 'fvs'
    && nc.wbs_node_id === nodeId
    && ['open', 'analysis', 'correcting'].includes(nc.status),
  )
}

/**
 * Aviso para NC de FVS que ainda impede aprovar. "Iniciar correção" no serviço leva a NC para Em correção;
 * "Pedir reinspeção" (com ação corretiva preenchida) a leva para Aguardando reinspeção; aprovar a FVS a resolve.
 */
export function blockingNcMessage(nc: { title: string; status: string }): string {
  if (nc.status === 'correcting') {
    return `A NC "${nc.title}" está em correção. Registre a ação corretiva e use "Pedir reinspeção" no serviço: a NC passa a Aguardando reinspeção e, aprovada a FVS, é resolvida.`
  }
  if (nc.status === 'open' || nc.status === 'analysis') {
    return `A NC "${nc.title}" ainda está ${nc.status === 'open' ? 'Aberta' : 'Em análise'}. Use "Iniciar correção" no serviço (a NC passa a Em correção), registre a ação corretiva e use "Pedir reinspeção" antes de aprovar.`
  }
  return `A NC "${nc.title}" ainda impede aprovar a FVS. Confira o status dela em Não conformidades.`
}

/** Mensagem de confirmação antes de selar uma FVS imutável (aprovar, reprovar ou descartar). */
export function inspectionConfirmMessage(action: 'approved' | 'rejected' | 'discarded'): string {
  const lead = action === 'approved'
    ? 'Aprovar esta FVS?'
    : action === 'rejected'
      ? 'Reprovar esta FVS? Será aberta uma não conformidade vinculada e'
      : 'Descartar esta FVS? Ela permanecerá no histórico e'
  const subject = action === 'approved' ? 'O registro' : 'o registro'
  return `${lead} ${subject} ficará imutável com hash de integridade e assinatura eletrônica simples (Lei 14.063/2020), que não substitui ART, RRT ou TRT.`
}

export type ItemLike = { id: string; text: string; required: boolean; position: number }
export type AnswerDraft = { answer: Answer | ''; justification: string }

/** Mesmas checagens de conclude_inspection, para avisar antes de enviar. Devolve a mensagem ou null. */
export function conclusionProblem(items: ItemLike[], answers: Record<string, AnswerDraft>, result: 'approved' | 'rejected',
  reason: string): string | null {
  for (const item of [...items].sort((a, b) => a.position - b.position)) {
    const a = answers[item.id]
    if (!a?.answer) {
      if (item.required) return `Responda o item ${item.position}: ${item.text}`
      continue
    }
    if (a.answer !== 'conforming' && !a.justification.trim()) {
      return a.answer === 'not_applicable'
        ? `Justifique o "não se aplica" do item ${item.position}.`
        : `Descreva o problema do item ${item.position}.`
    }
  }
  const given = Object.values(answers).map((a) => a.answer)
  if (result === 'approved') {
    if (given.includes('non_conforming')) return 'Há item não conforme: a FVS não pode ser aprovada.'
    if (!given.includes('conforming')) return 'Para aprovar, ao menos um item precisa estar conforme.'
  } else if (!reason.trim()) {
    return 'Informe o motivo da reprovação.'
  }
  return null
}

export type EvidenceLink = { item_id: string | null; attachment_id: string }

/**
 * Item que exige foto, respondido (exceto "não se aplica"), sem foto anexada: mesma regra do gatilho require_photos.
 * Serviço oculto sem foto fica com o banco, que conhece a configuração da empresa.
 */
export function photoProblem(items: readonly (ItemLike & { requires_photo?: boolean })[],
  answers: Record<string, AnswerDraft>, photos: readonly EvidenceLink[]): string | null {
  const withPhoto = new Set(photos.map((p) => p.item_id))
  const missing = [...items].sort((a, b) => a.position - b.position)
    .filter((i) => i.requires_photo && answers[i.id]?.answer && answers[i.id]?.answer !== 'not_applicable'
      && !withPhoto.has(i.id))
    .map((i) => i.position)
  return missing.length ? `Anexe foto aos itens que exigem foto (itens ${missing.join(', ')}).` : null
}

/** Respostas preenchidas no formato de save_inspection_answers. */
export function answersPayload(answers: Record<string, AnswerDraft>) {
  return Object.entries(answers).filter(([, a]) => a.answer)
    .map(([itemId, a]) => ({
      item_id: itemId, answer: a.answer,
      // Conforme não leva justificativa: texto que sobrou de outra resposta não entra na FVS.
      justification: a.answer === 'conforming' ? null : a.justification.trim() || null,
    }))
}

export type TemplateItemDraft = { text: string; required: boolean; requires_photo?: boolean }

/** Itens do editor de modelo, na ordem da tela (o banco numera); linhas vazias saem. */
export function templateItemsPayload(rows: readonly TemplateItemDraft[]) {
  return rows.map((r) => ({ text: r.text.trim(), required: r.required, requires_photo: r.requires_photo ?? false }))
    .filter((r) => r.text)
}

/** Indica se a lista editada na tela diverge dos itens já salvos no rascunho. */
export function templateItemsChanged(
  rows: readonly TemplateItemDraft[],
  saved: readonly TemplateItemDraft[],
): boolean {
  const current = templateItemsPayload(rows)
  if (current.length !== saved.length) return true
  return current.some((item, index) => {
    const prev = saved[index]
    return !prev || prev.text !== item.text || prev.required !== item.required
      || (prev.requires_photo ?? false) !== item.requires_photo
  })
}

export type WbsNodeLike = {
  id: string
  parent_id: string | null
  kind: WbsNodeKind
  active: boolean
}

/**
 * Serviços ativos cuja cadeia inteira de grupos ancestrais também está ativa (espelha app.wbs_chain_active).
 * Descarta órfãos (pai ausente) e ciclos defensivamente.
 */
export function activeChainServices<T extends WbsNodeLike>(nodes: readonly T[]): T[] {
  const byId = new Map<string, T>(nodes.map((n) => [n.id, n]))
  const memo = new Map<string, boolean>()

  const isChainActive = (node: T): boolean => {
    const cached = memo.get(node.id)
    if (cached !== undefined) return cached
    if (!node.active) {
      memo.set(node.id, false)
      return false
    }
    const visited = new Set<string>([node.id])
    let parentId = node.parent_id
    while (parentId !== null) {
      if (visited.has(parentId)) {
        memo.set(node.id, false)
        return false
      }
      visited.add(parentId)
      const parent = byId.get(parentId)
      if (!parent || !parent.active) {
        memo.set(node.id, false)
        return false
      }
      const parentCached = memo.get(parent.id)
      if (parentCached !== undefined) {
        memo.set(node.id, parentCached)
        return parentCached
      }
      parentId = parent.parent_id
    }
    memo.set(node.id, true)
    return true
  }

  return nodes.filter((n) => n.kind === 'service' && isChainActive(n))
}

export type FrozenInspectionAnswer = {
  position: number
  item_id: string
  text: string
  required: boolean
  answer: Answer | null
  justification: string | null
  /** Formato 2 (7b): ids das fotos anexadas ao item. */
  photos?: string[]
}

export type FrozenInspectionPayload = {
  format: number
  service_name: string
  attempt: number
  template_name: string
  template_version: number
  result: InspectionStatus
  reason: string | null
  notes: string | null
  result_at: string | null
  answers: FrozenInspectionAnswer[]
  /** Formato 2 (7b): ids das fotos gerais da FVS. */
  photos: string[]
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const isAnswer = (v: unknown): v is Answer =>
  v === 'conforming' || v === 'non_conforming' || v === 'not_applicable'

/** Ids das fotos de uma lista [{attachment_id, sha256}] do payload. */
const photoIds = (v: unknown): string[] => (Array.isArray(v)
  ? v.flatMap((p) => (isRecord(p) && typeof p.attachment_id === 'string' ? [p.attachment_id] : []))
  : [])

const isInspectionStatus = (v: unknown): v is InspectionStatus =>
  v === 'draft' || v === 'approved' || v === 'rejected' || v === 'discarded'

/** Interpreta o payload congelado da FVS concluída/descartada (formato 1) sem usar any. */
export function parseInspectionPayload(raw: Json | null): FrozenInspectionPayload | null {
  if (!isRecord(raw)) return null
  if (typeof raw.template_name !== 'string' || typeof raw.template_version !== 'number') return null
  if (typeof raw.service_name !== 'string' || typeof raw.attempt !== 'number') return null
  if (!isInspectionStatus(raw.result)) return null
  const rawAnswers = Array.isArray(raw.answers) ? raw.answers : []
  const answers: FrozenInspectionAnswer[] = []
  for (const item of rawAnswers) {
    if (!isRecord(item)) continue
    if (typeof item.position !== 'number' || typeof item.item_id !== 'string' || typeof item.text !== 'string') continue
    answers.push({
      position: item.position,
      item_id: item.item_id,
      text: item.text,
      required: Boolean(item.required),
      answer: isAnswer(item.answer) ? item.answer : null,
      justification: typeof item.justification === 'string' ? item.justification : null,
      photos: photoIds(item.photos),
    })
  }
  answers.sort((a, b) => a.position - b.position)
  return {
    format: typeof raw.format === 'number' ? raw.format : 1,
    service_name: raw.service_name,
    attempt: raw.attempt,
    template_name: raw.template_name,
    template_version: raw.template_version,
    result: raw.result,
    reason: typeof raw.reason === 'string' ? raw.reason : null,
    notes: typeof raw.notes === 'string' ? raw.notes : null,
    result_at: typeof raw.result_at === 'string' ? raw.result_at : null,
    answers,
    photos: photoIds(raw.photos),
  }
}
