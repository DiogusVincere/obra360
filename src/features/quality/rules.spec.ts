import { describe, expect, it } from 'vitest'
import {
  activeChainServices, answersPayload, blockingFvsNcs, blockingNcMessage, conclusionProblem, hasApprovedInspectionAfterNc,
  inspectionConfirmMessage, linkedFvsNcs, ncSteps, parseInspectionPayload, photoProblem, templateItemsChanged, templateItemsPayload,
} from './rules'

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
    expect(ncSteps('resolved', manager).map((s) => [s.to, s.needsReason])).toEqual([['closed', true], ['cancelled', true]])
    expect(ncSteps('resolved', field)).toEqual([])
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
      .toEqual([{ text: 'Prumo', required: true, requires_photo: false }])
  })
  it('detecta alterações não salvas nos itens do modelo', () => {
    const saved = [{ text: 'Prumo', required: true }, { text: 'Juntas', required: false }]
    expect(templateItemsChanged([{ text: ' Prumo ', required: true }, { text: 'Juntas', required: false }, { text: '  ', required: true }], saved))
      .toBe(false)
    expect(templateItemsChanged([{ text: 'Prumo ajustado', required: true }, { text: 'Juntas', required: false }], saved))
      .toBe(true)
    expect(templateItemsChanged([{ text: 'Prumo', required: false }, { text: 'Juntas', required: false }], saved))
      .toBe(true)
    expect(templateItemsChanged([{ text: 'Juntas', required: false }, { text: 'Prumo', required: true }], saved))
      .toBe(true)
    expect(templateItemsChanged([{ text: 'Prumo', required: true }], saved)).toBe(true)
  })
})

describe('reinspeção e vínculo NC↔FVS', () => {
  const manager = { manager: true, field: false }
  const fvsNc = { id: 'nc1', title: 'Prumo fora', origin: 'fvs' as const, wbs_node_id: 's1', inspection_id: 'i1',
    created_at: '2026-12-05T10:00:00Z' }
  const rejected = { id: 'i1', wbs_node_id: 's1', status: 'rejected' as const, attempt: 1 }

  it('detecta FVS aprovada em tentativa posterior à que abriu a NC e esconde "Voltar para correção"', () => {
    const approvedAfter = [rejected, { id: 'i2', wbs_node_id: 's1', status: 'approved' as const, attempt: 2 }]
    const approvedBefore = [{ id: 'i0', wbs_node_id: 's1', status: 'approved' as const, attempt: 0 }, rejected]
    const rejectedAfter = [rejected, { id: 'i2', wbs_node_id: 's1', status: 'rejected' as const, attempt: 2 }]
    const otherService = [rejected, { id: 'i9', wbs_node_id: 's2', status: 'approved' as const, attempt: 5 }]
    expect(hasApprovedInspectionAfterNc(fvsNc, approvedAfter)).toBe(true)
    expect(hasApprovedInspectionAfterNc(fvsNc, approvedBefore)).toBe(false)
    expect(hasApprovedInspectionAfterNc(fvsNc, rejectedAfter)).toBe(false)
    expect(hasApprovedInspectionAfterNc(fvsNc, otherService)).toBe(false)
    expect(hasApprovedInspectionAfterNc({ ...fvsNc, origin: 'inspection_visit' }, approvedAfter)).toBe(false)

    expect(ncSteps('awaiting_reinspection', manager, { canReturnToCorrection: false }).map((s) => s.to))
      .toEqual(['resolved', 'cancelled'])
  })

  it('filtra NCs de FVS vinculadas e bloqueadoras da aprovação', () => {
    const list = [
      { id: '1', title: 'Aberta', origin: 'fvs' as const, wbs_node_id: 's1', status: 'open' as const },
      { id: '2', title: 'Em análise', origin: 'fvs' as const, wbs_node_id: 's1', status: 'analysis' as const },
      { id: '3', title: 'Em correção', origin: 'fvs' as const, wbs_node_id: 's1', status: 'correcting' as const },
      { id: '4', title: 'Pronta', origin: 'fvs' as const, wbs_node_id: 's1', status: 'awaiting_reinspection' as const },
      { id: '5', title: 'Resolvida', origin: 'fvs' as const, wbs_node_id: 's1', status: 'resolved' as const },
      { id: '6', title: 'Encerrada', origin: 'fvs' as const, wbs_node_id: 's1', status: 'closed' as const },
      { id: '7', title: 'Vistoria', origin: 'inspection_visit' as const, wbs_node_id: 's1', status: 'open' as const },
      { id: '8', title: 'Outro serviço', origin: 'fvs' as const, wbs_node_id: 's2', status: 'open' as const },
    ]
    expect(linkedFvsNcs(list, 's1').map((n) => n.id)).toEqual(['1', '2', '3', '4', '5'])
    expect(blockingFvsNcs(list, 's1').map((n) => n.id)).toEqual(['1', '2', '3'])
  })
})

describe('cadeia ativa da EAP', () => {
  it('filtra serviços com próprio nó ou qualquer grupo ancestral inativo', () => {
    const nodes = [
      { id: 'g-ativo', parent_id: null, kind: 'group' as const, active: true },
      { id: 'g-inativo', parent_id: null, kind: 'group' as const, active: false },
      { id: 'sub-ativo-em-inativo', parent_id: 'g-inativo', kind: 'group' as const, active: true },
      { id: 'sub-ativo-em-ativo', parent_id: 'g-ativo', kind: 'group' as const, active: true },
      { id: 's-raiz', parent_id: null, kind: 'service' as const, active: true },
      { id: 's-ok', parent_id: 'sub-ativo-em-ativo', kind: 'service' as const, active: true },
      { id: 's-inativo', parent_id: 'sub-ativo-em-ativo', kind: 'service' as const, active: false },
      { id: 's-pai-inativo', parent_id: 'g-inativo', kind: 'service' as const, active: true },
      { id: 's-avo-inativo', parent_id: 'sub-ativo-em-inativo', kind: 'service' as const, active: true },
      { id: 's-orfao', parent_id: 'inexistente', kind: 'service' as const, active: true },
    ]
    expect(activeChainServices(nodes).map((n) => n.id)).toEqual(['s-raiz', 's-ok'])
  })

  it('protege contra ciclo em parent_id', () => {
    const cyclic = [
      { id: 'g1', parent_id: 'g2', kind: 'group' as const, active: true },
      { id: 'g2', parent_id: 'g1', kind: 'group' as const, active: true },
      { id: 's1', parent_id: 'g1', kind: 'service' as const, active: true },
    ]
    expect(activeChainServices(cyclic)).toEqual([])
  })
})

describe('confirmação e payload congelado da FVS', () => {
  it('mensagem de confirmação cita imutabilidade, hash, Lei 14.063/2020 e ART/RRT', () => {
    for (const action of ['approved', 'rejected', 'discarded'] as const) {
      const msg = inspectionConfirmMessage(action)
      expect(msg).toMatch(/imutável/)
      expect(msg).toMatch(/hash/)
      expect(msg).toMatch(/Lei 14\.063\/2020/)
      expect(msg).toMatch(/ART/)
      expect(msg).toMatch(/RRT/)
    }
  })

  it('interpreta payload congelado da FVS e ordena itens por posição', () => {
    const parsed = parseInspectionPayload({
      format: 1,
      service_name: 'Alvenaria',
      attempt: 2,
      template_name: 'Alvenaria padrão',
      template_version: 3,
      result: 'approved',
      reason: null,
      notes: 'Verificado em campo',
      result_at: '2026-12-05T14:30:00Z',
      answers: [
        { position: 2, item_id: 'i2', text: 'Juntas', required: true, answer: 'not_applicable', justification: 'Bloco estrutural' },
        { position: 1, item_id: 'i1', text: 'Prumo', required: true, answer: 'conforming', justification: null },
      ],
    })
    expect(parsed).not.toBeNull()
    expect(parsed?.template_name).toBe('Alvenaria padrão')
    expect(parsed?.template_version).toBe(3)
    expect(parsed?.answers.map((a) => a.position)).toEqual([1, 2])
    expect(parsed?.answers[1]?.justification).toBe('Bloco estrutural')
    expect(parseInspectionPayload(null)).toBeNull()
    expect(parseInspectionPayload({ format: 1 })).toBeNull()
  })
})

describe('foto obrigatória por item (7b)', () => {
  const items = [
    { id: 'a', text: 'Manta', required: true, position: 1, requires_photo: true },
    { id: 'b', text: 'Rodapé', required: true, position: 2, requires_photo: false },
    { id: 'c', text: 'Ralo', required: false, position: 3, requires_photo: true },
  ]
  const ok = { answer: 'conforming' as const, justification: '' }
  it('cobra foto só de item respondido que exige foto', () => {
    expect(photoProblem(items, { a: ok, b: ok }, [])).toBe('Anexe foto aos itens que exigem foto (itens 1).')
    expect(photoProblem(items, { a: ok, b: ok, c: ok }, [{ item_id: 'a', attachment_id: 'f1' }]))
      .toBe('Anexe foto aos itens que exigem foto (itens 3).')
    expect(photoProblem(items, { a: ok, b: ok }, [{ item_id: 'a', attachment_id: 'f1' }])).toBeNull()
  })
  it('"não se aplica" e foto geral não contam como foto do item', () => {
    expect(photoProblem(items, { a: { answer: 'not_applicable', justification: 'x' }, b: ok }, [])).toBeNull()
    expect(photoProblem(items, { a: ok }, [{ item_id: null, attachment_id: 'f1' }])).toContain('itens 1')
  })
  it('marcar ou desmarcar "exige foto" conta como alteração do modelo', () => {
    const saved = [{ text: 'Manta', required: true, requires_photo: false }]
    expect(templateItemsChanged([{ text: 'Manta', required: true, requires_photo: true }], saved)).toBe(true)
    expect(templateItemsChanged([{ text: 'Manta', required: true }], saved)).toBe(false)
  })
})

describe('payload formato 2', () => {
  it('lê as fotos por item e gerais da FVS concluída', () => {
    const p = parseInspectionPayload({ format: 2, service_name: 'S', attempt: 1, template_name: 'T', template_version: 1,
      result: 'approved', photos: [{ attachment_id: 'g1', sha256: 'x' }],
      answers: [{ position: 1, item_id: 'a', text: 'Manta', required: true, answer: 'conforming',
        photos: [{ attachment_id: 'f1', sha256: 'y' }, { sha256: 'sem id' }] }] })
    expect(p?.photos).toEqual(['g1'])
    expect(p?.answers[0]?.photos).toEqual(['f1'])
  })
})

describe('aviso de NC que bloqueia a aprovação', () => {
  it('NC em correção manda registrar a ação e pedir a reinspeção do serviço', () => {
    const msg = blockingNcMessage({ title: 'Juntas', status: 'correcting' })
    expect(msg).toContain('"Juntas"')
    expect(msg).toContain('use "Pedir reinspeção" no serviço')
    expect(msg).toContain('resolvida')
  })
  it('NC aberta ou em análise manda iniciar a correção do serviço', () => {
    expect(blockingNcMessage({ title: 'X', status: 'open' })).toContain('Aberta')
    expect(blockingNcMessage({ title: 'X', status: 'analysis' })).toContain('Em análise')
    expect(blockingNcMessage({ title: 'X', status: 'open' })).toContain('Iniciar correção')
  })
  it('NC bloqueante em status inesperado recebe mensagem genérica', () => {
    expect(blockingNcMessage({ title: 'X', status: 'awaiting_reinspection' })).toContain('ainda impede aprovar')
  })
})
