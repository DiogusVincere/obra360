import type { Tables } from '@/shared/types/database'

type Indicators = Pick<Tables<'project_indicators'>,
  'missing_execution_responsibility' | 'permit_expired' | 'permit_expiring' | 'closure_reminder'>

/**
 * Alertas da obra, na ordem em que aparecem. O cálculo (datas em America/Sao_Paulo, 30 dias, status monitorados)
 * fica na view `project_indicators` (pgTAP 07); aqui só se escolhe o texto. Os alertas pedem conferência ao
 * responsável técnico: não afirmam exigência legal nem validade de documento.
 */
export function projectAlerts(indicators: Partial<Indicators> | null | undefined): string[] {
  if (!indicators) return []
  const alerts: string[] = []
  if (indicators.missing_execution_responsibility) {
    alerts.push('Nenhuma ART/RRT/TRT de execução ativa registrada. Confirme com o responsável técnico se é exigida nesta obra.')
  }
  if (indicators.permit_expired) alerts.push('Alvará: validade informada já passou. Confirme a renovação.')
  else if (indicators.permit_expiring) alerts.push('Alvará vence em até 30 dias.')
  if (indicators.closure_reminder) {
    alerts.push('Verifique com o responsável técnico se é preciso solicitar a baixa no conselho.')
  }
  return alerts
}
