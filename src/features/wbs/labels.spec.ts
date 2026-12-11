import { describe, expect, it } from 'vitest'
import { finishLabel, parseDecimal, serviceStatus, statusMessage, validatedWithoutClientPhoto } from './labels'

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

describe('enviar para inspeção ao concluir (US-27)', () => {
  it('serviço que exige inspeção: o botão e a mensagem dizem que vai para inspeção', () => {
    expect(finishLabel(true)).toBe('Concluir e enviar para inspeção')
    expect(statusMessage('finished', true)).toBe('Execução finalizada e enviada para inspeção.')
  })
  it('serviço sem inspeção exigida: só concluir', () => {
    expect(finishLabel(false)).toBe('Concluir')
    expect(finishLabel(null)).toBe('Concluir')
    expect(statusMessage('finished', false)).toBe('Status: Concluído.')
    expect(statusMessage('suspended', true)).toBe('Status: Suspenso.')
  })
})

describe('lembrete de validado sem foto ao cliente', () => {
  const node = { id: 'n1', kind: 'service', quality_status: 'approved' }
  it('avisa só quando aprovado e sem foto visível', () => {
    expect(validatedWithoutClientPhoto(node, new Set())).toBe(true)
    expect(validatedWithoutClientPhoto(node, new Set(['n1']))).toBe(false)
    expect(validatedWithoutClientPhoto({ ...node, quality_status: 'rejected' }, new Set())).toBe(false)
    expect(validatedWithoutClientPhoto({ ...node, kind: 'group' }, new Set())).toBe(false)
  })
  it('não avisa quando a consulta não foi feita', () => {
    expect(validatedWithoutClientPhoto(node, null)).toBe(false)
  })
})
