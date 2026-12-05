import { describe, expect, it } from 'vitest'
import { answersPayload, conclusionProblem, ncSteps, templateItemsPayload } from './rules'

const items = [
  { id: 'a', text: 'Prumo', required: true, position: 1 },
  { id: 'b', text: 'Juntas', required: true, position: 2 },
  { id: 'c', text: 'Limpeza', required: false, position: 3 },
]

describe('conclusão da FVS', () => {
  it('cobra item obrigatório sem resposta', () => {
    expect(conclusionProblem(items, { a: { answer: 'conforming', justification: '' } }, 'approved', ''))
      .toBe('Responda o item 2: Juntas')
  })
  it('exige justificativa para não conforme e não se aplica', () => {
    const base = { a: { answer: 'conforming' as const, justification: '' } }
    expect(conclusionProblem(items, { ...base, b: { answer: 'non_conforming', justification: ' ' } }, 'rejected', 'x'))
      .toBe('Descreva o problema do item 2.')
    expect(conclusionProblem(items, { ...base, b: { answer: 'not_applicable', justification: '' } }, 'approved', ''))
      .toBe('Justifique o "não se aplica" do item 2.')
  })
  it('não aprova com não conforme nem só com não se aplica', () => {
    expect(conclusionProblem(items, { a: { answer: 'conforming', justification: '' },
      b: { answer: 'non_conforming', justification: 'aberta' } }, 'approved', '')).toMatch(/não pode ser aprovada/)
    expect(conclusionProblem(items, { a: { answer: 'not_applicable', justification: 'x' },
      b: { answer: 'not_applicable', justification: 'y' } }, 'approved', '')).toMatch(/ao menos um item/)
  })
  it('reprovação exige motivo; com tudo certo não há problema', () => {
    const ok = { a: { answer: 'conforming' as const, justification: '' }, b: { answer: 'conforming' as const, justification: '' } }
    expect(conclusionProblem(items, ok, 'rejected', ' ')).toBe('Informe o motivo da reprovação.')
    expect(conclusionProblem(items, ok, 'approved', '')).toBeNull()
  })
})

describe('passos da NC', () => {
  const manager = { manager: true, field: false }
  const field = { manager: false, field: true }
  it('equipe de campo só leva à correção e pede reinspeção', () => {
    expect(ncSteps('open', field)).toEqual([])
    expect(ncSteps('analysis', field).map((s) => s.to)).toEqual(['correcting'])
    expect(ncSteps('correcting', field).map((s) => s.to)).toEqual(['awaiting_reinspection'])
    expect(ncSteps('awaiting_reinspection', field)).toEqual([])
  })
  it('gestor avança, volta, encerra e cancela com motivo quando preciso', () => {
    expect(ncSteps('awaiting_reinspection', manager).map((s) => [s.to, s.needsReason]))
      .toEqual([['resolved', false], ['correcting', true], ['cancelled', true]])
    expect(ncSteps('resolved', manager).map((s) => [s.to, s.needsReason])).toEqual([['closed', true]])
    expect(ncSteps('closed', manager)).toEqual([])
    expect(ncSteps('cancelled', manager)).toEqual([])
  })
})

describe('payloads', () => {
  it('respostas vazias não vão; justificativa vazia vira null', () => {
    expect(answersPayload({ a: { answer: 'not_applicable', justification: ' ' }, b: { answer: '', justification: '' } }))
      .toEqual([{ item_id: 'a', answer: 'not_applicable', justification: null }])
  })
  it('item conforme descarta a justificativa que sobrou', () => {
    expect(answersPayload({ a: { answer: 'conforming', justification: 'era não conforme' } }))
      .toEqual([{ item_id: 'a', answer: 'conforming', justification: null }])
  })
  it('itens do modelo sem linhas vazias', () => {
    expect(templateItemsPayload([{ text: ' Prumo ', required: true }, { text: '  ', required: true }]))
      .toEqual([{ text: 'Prumo', required: true }])
  })
})
