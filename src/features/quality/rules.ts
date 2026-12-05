// Regras puras da qualidade (módulo 7a). Espelham as RPCs para orientar a tela; quem decide é o banco.
import type { Database } from '@/shared/types/database'

type Enums = Database['public']['Enums']
export type InspectionStatus = Enums['inspection_status']
export type Answer = Enums['inspection_answer']
export type NcStatus = Enums['nc_status']
export type NcSeverity = Enums['nc_severity']
export type NcOrigin = Enums['nc_origin']
export type QualityStatus = Enums['service_quality_status']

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
export function ncSteps(from: NcStatus, who: { manager: boolean; field: boolean }): NcStep[] {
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
  if (who.manager && from === 'awaiting_reinspection') {
    steps.push({ to: 'correcting', label: 'Voltar para correção', needsReason: true })
  }
  if (who.manager && !['resolved', 'closed', 'cancelled'].includes(from)) {
    steps.push({ to: 'cancelled', label: 'Cancelar NC', needsReason: true })
  }
  return steps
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

/** Respostas preenchidas no formato de save_inspection_answers. */
export function answersPayload(answers: Record<string, AnswerDraft>) {
  return Object.entries(answers).filter(([, a]) => a.answer)
    .map(([itemId, a]) => ({
      item_id: itemId, answer: a.answer,
      // Conforme não leva justificativa: texto que sobrou de outra resposta não entra na FVS.
      justification: a.answer === 'conforming' ? null : a.justification.trim() || null,
    }))
}

/** Itens do editor de modelo, na ordem da tela (o banco numera); linhas vazias saem. */
export function templateItemsPayload(rows: { text: string; required: boolean }[]) {
  return rows.map((r) => ({ text: r.text.trim(), required: r.required })).filter((r) => r.text)
}
