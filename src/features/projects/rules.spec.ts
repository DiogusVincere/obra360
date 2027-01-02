import { describe, expect, it } from 'vitest'
import { ALERT_TEXTS, dateProblem, PERMIT_WARNING_DAYS, projectAlerts } from './rules'

const none = { missing_execution_responsibility: false, permit_expired: false, permit_expiring: false, closure_reminder: false }

describe('alertas da obra (ART/RRT/TRT e alvará)', () => {
  it('sem indicadores, objeto vazio ou sem alerta: nada', () => {
    expect(projectAlerts(null)).toEqual([])
    expect(projectAlerts(undefined)).toEqual([])
    expect(projectAlerts({})).toEqual([])
    expect(projectAlerts(none)).toEqual([])
  })
  it('valores nulos (view sem dado) não geram alerta', () => {
    expect(projectAlerts({ missing_execution_responsibility: null, permit_expired: null, permit_expiring: null,
      closure_reminder: null })).toEqual([])
  })
  it('alvará vencido: pede para confirmar a situação na prefeitura, sem supor que só a renovação resolve', () => {
    const [alert] = projectAlerts({ ...none, permit_expired: true })
    expect(alert).toBe(ALERT_TEXTS.permitExpired)
    expect(alert).toContain('validade informada')
    expect(alert).toContain('renovação ou prorrogação')
    expect(alert).toContain('atualize o cadastro')
  })
  it('alvará vencendo: fala da validade informada, usa a janela da constante e pede conferência ao RT', () => {
    const [alert] = projectAlerts({ ...none, permit_expiring: true })
    expect(alert).toBe(ALERT_TEXTS.permitExpiring)
    expect(alert).toContain(`em até ${PERMIT_WARNING_DAYS} dias`)
    expect(alert).toContain('Validade do alvará informada no cadastro')
    expect(alert).toContain('responsável técnico')
  })
  it('vencido prevalece sobre vencendo (nunca mostra os dois)', () => {
    expect(projectAlerts({ ...none, permit_expired: true, permit_expiring: true })).toEqual([ALERT_TEXTS.permitExpired])
  })
  it('sem ART/RRT/TRT de execução pede confirmação ao responsável técnico, sem afirmar exigência', () => {
    const [alert] = projectAlerts({ ...none, missing_execution_responsibility: true })
    expect(alert).toContain('ART/RRT/TRT de execução')
    expect(alert).toContain('Confirme com o responsável técnico se é exigida')
  })
  it('lembrete de baixa sozinho diz de qual documento é (ART/RRT/TRT), sem afirmar obrigação', () => {
    const alerts = projectAlerts({ ...none, closure_reminder: true })
    expect(alerts).toEqual([ALERT_TEXTS.closureReminder])
    expect(alerts[0]).toContain('solicitar a baixa dessa ART/RRT/TRT')
    expect(alerts[0]).toContain('Confirme com o responsável técnico se é preciso')
    expect(alerts[0]).toContain('ou se basta atualizar este cadastro')
  })
  it('todos os alertas na ordem: responsabilidade, alvará, baixa', () => {
    expect(projectAlerts({ missing_execution_responsibility: true, permit_expired: false, permit_expiring: true,
      closure_reminder: true })).toEqual([ALERT_TEXTS.missingResponsibility, ALERT_TEXTS.permitExpiring,
      ALERT_TEXTS.closureReminder])
  })
})

describe('datas da obra', () => {
  const blank = { planned_start: '', planned_end: '', actual_start: '', actual_end: '', handover_on: '', warranty_until: '' }
  it('na ordem, ou com uma das duas vazia, não há problema', () => {
    expect(dateProblem(blank)).toBeNull()
    expect(dateProblem({ ...blank, planned_start: '2026-12-01', planned_end: '2026-12-01' })).toBeNull()
    expect(dateProblem({ ...blank, planned_end: '2026-12-01' })).toBeNull()
  })
  it('cada par fora de ordem diz qual campo', () => {
    expect(dateProblem({ ...blank, planned_start: '2026-12-02', planned_end: '2026-12-01' })).toBe('O fim previsto não pode ser antes do início previsto.')
    expect(dateProblem({ ...blank, actual_start: '2026-12-02', actual_end: '2026-12-01' })).toBe('O fim real não pode ser antes do início real.')
    expect(dateProblem({ ...blank, handover_on: '2026-12-02', warranty_until: '2026-12-01' })).toBe('O fim da garantia não pode ser antes da entrega.')
  })
})
