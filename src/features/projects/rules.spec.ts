import { describe, expect, it } from 'vitest'
import { projectAlerts } from './rules'

const none = { missing_execution_responsibility: false, permit_expired: false, permit_expiring: false, closure_reminder: false }

describe('alertas da obra (ART/RRT/TRT e alvará)', () => {
  it('sem indicadores ou sem alerta: nada', () => {
    expect(projectAlerts(null)).toEqual([])
    expect(projectAlerts(undefined)).toEqual([])
    expect(projectAlerts(none)).toEqual([])
    expect(projectAlerts({ ...none, permit_expired: null, permit_expiring: null })).toEqual([])
  })
  it('alvará vencido pede renovação', () => {
    expect(projectAlerts({ ...none, permit_expired: true })).toEqual(['Alvará: validade informada já passou. Confirme a renovação.'])
  })
  it('alvará vencendo avisa os 30 dias', () => {
    expect(projectAlerts({ ...none, permit_expiring: true })).toEqual(['Alvará vence em até 30 dias.'])
  })
  it('vencido prevalece sobre vencendo (nunca mostra os dois)', () => {
    expect(projectAlerts({ ...none, permit_expired: true, permit_expiring: true }))
      .toEqual(['Alvará: validade informada já passou. Confirme a renovação.'])
  })
  it('sem ART/RRT/TRT de execução pede confirmação ao responsável técnico, sem afirmar exigência', () => {
    const [alert] = projectAlerts({ ...none, missing_execution_responsibility: true })
    expect(alert).toContain('ART/RRT/TRT de execução')
    expect(alert).toContain('Confirme com o responsável técnico se é exigida')
  })
  it('todos os alertas na ordem: responsabilidade, alvará, baixa', () => {
    expect(projectAlerts({ missing_execution_responsibility: true, permit_expired: false, permit_expiring: true,
      closure_reminder: true })).toEqual([
      'Nenhuma ART/RRT/TRT de execução ativa registrada. Confirme com o responsável técnico se é exigida nesta obra.',
      'Alvará vence em até 30 dias.',
      'Verifique com o responsável técnico se é preciso solicitar a baixa no conselho.',
    ])
  })
})
