import { describe, expect, it } from 'vitest'
import { parseDecimal, serviceStatus } from './labels'

describe('rótulo do status (concluído derivado, ADR-0002)', () => {
  it('finalizado sem inspeção exigida é Concluído', () => {
    expect(serviceStatus({ op_status: 'finished', requires_inspection: false, quality_status: 'not_applicable' }))
      .toEqual({ label: 'Concluído', ok: true })
  })
  it('finalizado aguardando inspeção ou reprovado é Execução finalizada', () => {
    for (const quality of ['awaiting_inspection', 'rejected']) {
      expect(serviceStatus({ op_status: 'finished', requires_inspection: true, quality_status: quality }))
        .toEqual({ label: 'Execução finalizada', ok: false })
    }
  })
  it('finalizado com inspeção aprovada é Concluído', () => {
    expect(serviceStatus({ op_status: 'finished', requires_inspection: true, quality_status: 'approved' })?.ok).toBe(true)
  })
  it('grupo não tem status', () => {
    expect(serviceStatus({ op_status: null, requires_inspection: null, quality_status: null })).toBeNull()
  })
})

describe('número digitado em pt-BR', () => {
  it('aceita vírgula e ponto', () => {
    expect(parseDecimal('40,5')).toBe(40.5)
    expect(parseDecimal(' 12.25 ')).toBe(12.25)
  })
  it('vazio ou inválido vira null', () => {
    expect(parseDecimal('')).toBeNull()
    expect(parseDecimal('abc')).toBeNull()
  })
})
