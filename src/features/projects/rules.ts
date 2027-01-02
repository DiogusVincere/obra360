import type { Tables } from '@/shared/types/database'

/**
 * Antecedência do aviso de alvará, em dias. É a mesma janela da view `project_indicators` (`permit_expiring`,
 * migração c01): mudar uma exige mudar a outra. Prazo operacional do app, não prazo legal.
 */
export const PERMIT_WARNING_DAYS = 30

type ProjectDates = { planned_start: string; planned_end: string; actual_start: string; actual_end: string; handover_on: string; warranty_until: string }

/** Mesmas regras do banco (fim depois do início; garantia depois da entrega), ditas antes de enviar e com o nome do campo. */
export function dateProblem(f: ProjectDates): string | null {
  if (f.planned_start && f.planned_end && f.planned_end < f.planned_start) return 'O fim previsto não pode ser antes do início previsto.'
  if (f.actual_start && f.actual_end && f.actual_end < f.actual_start) return 'O fim real não pode ser antes do início real.'
  if (f.handover_on && f.warranty_until && f.warranty_until < f.handover_on) return 'O fim da garantia não pode ser antes da entrega.'
  return null
}

export const ALERT_TEXTS = {
  missingResponsibility:
    'Nenhuma ART/RRT/TRT de execução ativa registrada. Confirme com o responsável técnico se é exigida nesta obra.',
  permitExpired: 'Alvará: a validade informada no cadastro já passou. Confirme a situação do alvará com o responsável '
    + 'técnico e com a prefeitura (renovação ou prorrogação) e atualize o cadastro se houver nova validade.',
  permitExpiring: `Validade do alvará informada no cadastro termina em até ${PERMIT_WARNING_DAYS} dias. `
    + 'Confira com o responsável técnico.',
  closureReminder: 'Obra concluída ou em garantia, mas com ART/RRT/TRT ainda ativa no cadastro. Confirme com o '
    + 'responsável técnico se é preciso solicitar a baixa dessa ART/RRT/TRT no conselho profissional ou se basta atualizar '
    + 'este cadastro.',
} as const

type Indicators = Pick<Tables<'project_indicators'>,
  'missing_execution_responsibility' | 'permit_expired' | 'permit_expiring' | 'closure_reminder'>

/**
 * Alertas da obra, na ordem em que aparecem. O cálculo (datas em America/Sao_Paulo, PERMIT_WARNING_DAYS, status monitorados)
 * fica na view `project_indicators` (pgTAP 07); aqui só se escolhe o texto. Os alertas pedem conferência ao
 * responsável técnico: não afirmam exigência legal nem validade de documento.
 */
export function projectAlerts(indicators: Partial<Indicators> | null | undefined): string[] {
  if (!indicators) return []
  const alerts: string[] = []
  if (indicators.missing_execution_responsibility) {
    alerts.push(ALERT_TEXTS.missingResponsibility)
  }
  if (indicators.permit_expired) alerts.push(ALERT_TEXTS.permitExpired)
  else if (indicators.permit_expiring) alerts.push(ALERT_TEXTS.permitExpiring)
  if (indicators.closure_reminder) alerts.push(ALERT_TEXTS.closureReminder)
  return alerts
}
