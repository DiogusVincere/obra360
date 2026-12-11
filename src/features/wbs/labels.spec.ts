import { describe, expect, it } from 'vitest'
import { finishLabel, parseDecimal, queueStatusLabel, serviceStatus, statusMessage, validatedWithoutClientPhoto } from './labels'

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
  const server = (over: Partial<Parameters<typeof statusMessage>[1] & object> = {}) =>
    ({ op_status: 'finished', quality_status: 'awaiting_inspection', requires_inspection: true, ...over }) as const
  it('o botão avisa que o serviço vai para inspeção quando ela é exigida', () => {
    expect(finishLabel(true)).toBe('Concluir e enviar para inspeção')
    expect(finishLabel(false)).toBe('Concluir')
    expect(finishLabel(null)).toBe('Concluir')
  })
  it('a confirmação segue o estado devolvido pelo servidor', () => {
    expect(statusMessage('finished', server())).toBe('Execução finalizada e enviada para inspeção.')
    expect(statusMessage('finished', server({ requires_inspection: false, quality_status: 'not_applicable' }))).toBe('Status: Concluído.')
  })
  it('exigência mudou entre a leitura e o envio: vale o que o servidor devolveu', () => {
    // Tela leu "sem inspeção", mas o servidor encaminhou o serviço.
    expect(statusMessage('finished', server())).toBe('Execução finalizada e enviada para inspeção.')
    // Tela leu "com inspeção", mas o servidor não encaminhou.
    expect(statusMessage('finished', server({ requires_inspection: false, quality_status: 'not_applicable' }))).not.toMatch(/inspeção/)
    // Exige inspeção, mas não está aguardando: não afirma o envio.
    expect(statusMessage('finished', server({ quality_status: 'rejected' }))).toBe('Execução finalizada.')
  })
  it('offline: não afirma o destino e diz que será confirmado ao sincronizar', () => {
    expect(statusMessage('finished', null)).toMatch(/confirmado ao sincronizar/)
    expect(statusMessage('finished', null)).not.toMatch(/enviada para inspeção/)
  })
  it('outras transições e rótulo da fila', () => {
    expect(statusMessage('suspended', null)).toBe('Status: Suspenso.')
    expect(queueStatusLabel('finished')).toBe('Finalizar execução')
    expect(queueStatusLabel('in_progress')).toBe('Em andamento')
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
