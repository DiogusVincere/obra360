import { describe, expect, it } from 'vitest'
import {
  finishConfirmation, finishLabel, parseDecimal, QUEUED_MESSAGE, queueLabel, queueStatusLabel, serviceStatus, statusMessage,
  validatedWithoutClientPhoto,
} from './labels'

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
  it('o botão fala em finalizar a execução, não em concluir, quando há inspeção', () => {
    expect(finishLabel(true)).toBe('Finalizar execução e enviar para inspeção')
    expect(finishLabel(false)).toBe('Concluir')
    expect(finishLabel(null)).toBe('Concluir')
  })
  it('a confirmação pergunta com o nome do serviço e avisa que só o engenheiro reabre', () => {
    const c = finishConfirmation('Alvenaria', true)
    expect(c.question).toBe('Finalizar a execução de Alvenaria e enviar para inspeção? Depois disso, só o engenheiro pode reabrir.')
    expect([c.confirm, c.cancel]).toEqual(['Finalizar e enviar', 'Cancelar'])
    expect(finishConfirmation('Alvenaria', false).question).toBe('Concluir Alvenaria? Depois disso, só o engenheiro pode reabrir.')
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
  it('offline: diz que a finalização ficou guardada e o envio acontece com a internet e o app aberto', () => {
    const m = statusMessage('finished', null, true)
    expect(m).toBe('A finalização ficou guardada neste aparelho. O envio para inspeção acontece quando a internet voltar, com o app aberto.')
    expect(statusMessage('finished', null, false)).not.toMatch(/inspeção/)
  })
  it('offline em outra transição usa a mensagem genérica com aviso de erro', () => {
    expect(statusMessage('suspended', null)).toBe(QUEUED_MESSAGE)
    expect(QUEUED_MESSAGE).toMatch(/com o app aberto.*avisaremos aqui/)
  })
  it('servidor sem op_status: mensagem neutra; status diferente do pedido: explica', () => {
    expect(statusMessage('finished', server({ op_status: null }))).toBe('Não foi possível confirmar o novo status. Atualize a tela para conferir.')
    expect(statusMessage('finished', server({ op_status: 'in_progress' }))).toMatch(/não mudou para "Concluído".*continua "Em andamento"/)
  })
  it('rótulo curto do destino na fila', () => {
    expect(queueStatusLabel('finished')).toBe('Finalizar execução')
    expect(queueStatusLabel('in_progress')).toBe('Em andamento')
  })
  it('rótulo da fila sem seta nem prefixo técnico', () => {
    expect(queueLabel('Alvenaria', 'finished', true)).toBe('Alvenaria: finalizar execução e enviar para inspeção')
    expect(queueLabel('Alvenaria', 'finished', false)).toBe('Alvenaria: concluir')
    expect(queueLabel('Alvenaria', 'in_progress', null)).not.toMatch(/→|Status/)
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
