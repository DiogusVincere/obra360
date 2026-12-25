import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hasUnsavedEdits, LEAVE_MESSAGE } from '@/shared/lib/unsavedEdits'
import QualityView from './QualityView.vue'

const api = vi.hoisted(() => ({
  qualityAccess: vi.fn(async () => ({ userId: 'eng', manager: true, field: false, canValidate: true })),
  listServices: vi.fn(), listInspections: vi.fn(), listTemplates: vi.fn(),
  listNonconformities: vi.fn(async (): Promise<unknown[]> => []), listNcPhotos: vi.fn(async () => []), listInspectionPhotos: vi.fn(async () => []),
  listResponsibles: vi.fn(async () => []), createNonconformity: vi.fn(), saveAnswers: vi.fn(), concludeInspection: vi.fn(), inspectionStatus: vi.fn(), getInspectionDetail: vi.fn(), changeQualityStatus: vi.fn(), updateNonconformity: vi.fn(), changeNcStatus: vi.fn(), discardInspection: vi.fn(),
}))
vi.mock('./api', async (original) => ({ ...await original<typeof import('./api')>(), ...api }))
vi.mock('./EvidencePhotos.vue', () => ({ default: { render: () => null } }))
vi.mock('@/services/supabase', () => {
  const project: object = new Proxy({}, {
    get: (_, prop) => prop === 'then'
      ? (ok: (value: unknown) => unknown) =>
          Promise.resolve({ data: { name: 'Obra DEMONSTRATIVA', status: 'in_progress', archived_at: null }, error: null }).then(ok)
      : () => project,
  })
  return { supabase: { from: () => project } }
})

const service = (id: string, quality_status: string) => ({
  id, name: `Serviço ${id} DEMONSTRATIVO`, op_status: 'finished', quality_status, requires_inspection: true, is_hidden_work: false,
})
let view: VueWrapper
const button = (label: string) => view.findAll('button').find((b) => b.text() === label)!
/** Campo "Ação corretiva": a ação rápida (campo solto, com id) ou a edição aberta (campo dentro do rótulo). */
const actionField = () => (view.find('input[id^="acao-"]').exists() ? view.get<HTMLInputElement>('input[id^="acao-"]')
  : view.findAll('label').find((l) => l.text().startsWith('Ação corretiva'))!.get<HTMLInputElement>('input, textarea'))

beforeEach(async () => {
  api.saveAnswers.mockReset()
  api.concludeInspection.mockReset()
  api.inspectionStatus.mockReset()
  api.getInspectionDetail.mockReset()
  api.changeQualityStatus.mockReset()
  api.listServices.mockResolvedValue([service('a', 'awaiting_inspection'), service('b', 'rejected')])
  api.listInspections.mockResolvedValue([{
    id: 'fvs', wbs_node_id: 'a', template_version_id: 'v1', status: 'draft', created_by: 'eng', attempt: 1, notes: null, answers: [],
  }])
  api.listTemplates.mockResolvedValue([{
    id: 't', name: 'Modelo DEMONSTRATIVO', archived_at: null,
    versions: [{ id: 'v1', version: 1, published_at: '2026-12-01T10:00:00Z', items: [
      { id: 'i1', position: 1, text: 'Item DEMONSTRATIVO', required: true, requires_photo: false },
    ] }],
  }])
  view = mount(QualityView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
})
afterEach(() => view.unmount())

it('FVS: abrir a ficha não conta; resposta conta até salvar', async () => {
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  expect(view.find('input[type="radio"]').exists()).toBe(true)
  expect(hasUnsavedEdits()).toBe(false)
  await view.get('input[value="conforming"]').setValue(true)
  expect(hasUnsavedEdits()).toBe(true)
  api.saveAnswers.mockRejectedValueOnce(new Error('sem rede'))
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(true)
  let finish = () => {}
  api.saveAnswers.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve }))
  await view.get('form').trigger('submit')
  // Enquanto grava, nada pode ser digitado: entraria como salvo sem ter sido enviado.
  expect(view.get('textarea').element.matches(':disabled')).toBe(true)
  finish()
  await flushPromises()
  expect(api.saveAnswers).toHaveBeenCalledTimes(2)
  expect(hasUnsavedEdits()).toBe(false)
  await view.get('textarea').setValue('Observação DEMONSTRATIVA')
  expect(hasUnsavedEdits()).toBe(true)
})

it('observação da correção conta até mudar a situação do serviço', async () => {
  const note = view.findAll('label').find((l) => l.text().startsWith('Observação (opcional)'))!
  await note.get('input').setValue('Motivo DEMONSTRATIVO')
  expect(hasUnsavedEdits()).toBe(true)
  let finish = () => {}
  api.changeQualityStatus.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve }))
  await button('Iniciar correção').trigger('click')
  expect(note.get('input').element.disabled).toBe(true)
  finish()
  await flushPromises()
  expect(api.changeQualityStatus).toHaveBeenCalledWith('b', 'in_correction', 'Motivo DEMONSTRATIVO')
  expect(hasUnsavedEdits()).toBe(false)
})

it('ação corretiva digitada deixa de contar se outra pessoa encerrar a NC (o campo sai da tela)', async () => {
  const nc = (status: string) => ({ id: 'nc', title: 'NC DEMONSTRATIVA', status, severity: 'medium', origin: 'inspection_visit',
    wbs_node_id: null, responsible_id: null, corrective_action: null, created_at: '2026-12-01T10:00:00Z' })
  api.listNonconformities.mockResolvedValueOnce([nc('open')])
  view.unmount()
  view = mount(QualityView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  await actionField().setValue('Refazer DEMONSTRATIVO')
  expect(hasUnsavedEdits()).toBe(true)
  api.listNonconformities.mockResolvedValueOnce([nc('closed')])
  await button('Iniciar correção').trigger('click')
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(false)
})

it('FVS com resposta não salva: fechar pergunta, e reabrir a mesma ficha não recarrega', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  await view.get('input[value="conforming"]').setValue(true)
  await button('Fechar ficha').trigger('click')
  expect(confirm).toHaveBeenCalledOnce()
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  expect(confirm).toHaveBeenCalledOnce()
  expect((view.get('input[value="conforming"]').element as HTMLInputElement).checked).toBe(true)
  confirm.mockRestore()
})

it('NC em edição: abrir outra pergunta antes de descartar o que foi digitado', async () => {
  view.unmount()
  const nc = (id: string) => ({
    id, title: `NC ${id} DEMONSTRATIVA`, description: null, severity: 'medium', probable_cause: null, corrective_action: null,
    responsible_id: null, due_on: null, visible_to_client: false, status: 'open', wbs_node_id: null, inspection_id: null,
    origin: 'inspection_visit', created_by: 'eng', created_at: '2026-12-01T10:00:00Z',
  })
  api.listNonconformities.mockResolvedValue([nc('um'), nc('dois')])
  view = mount(QualityView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const edit = () => view.findAll('button').filter((b) => b.text() === 'Editar NC')
  await edit()[0]!.trigger('click')
  const title = () => view.findAll('input').find((i) => (i.element as HTMLInputElement).value.startsWith('NC um'))
  await title()!.setValue('NC um DEMONSTRATIVA, digitado')
  await edit()[0]!.trigger('click')
  expect(confirm).toHaveBeenCalledOnce()
  expect((title()!.element as HTMLInputElement).value).toBe('NC um DEMONSTRATIVA, digitado')
  confirm.mockRestore()
  api.listNonconformities.mockResolvedValue([])
})

it('abrir outra ficha com resposta não salva pergunta antes', async () => {
  const draft = (id: string, node: string) => ({ id, wbs_node_id: node, template_version_id: 'v1', status: 'draft', created_by: 'eng',
    attempt: 1, notes: null, answers: [] })
  view.unmount()
  api.listServices.mockResolvedValue([service('a', 'awaiting_inspection'), service('c', 'awaiting_inspection')])
  api.listInspections.mockResolvedValue([draft('fvs', 'a'), draft('outra', 'c')])
  view = mount(QualityView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const [first, second] = view.findAll('button').filter((b) => b.text() === 'Continuar FVS')
  await first!.trigger('click')
  await view.get('textarea').setValue('Observação DEMONSTRATIVA')
  await second!.trigger('click')
  expect(confirm).toHaveBeenCalledOnce()
  expect(view.get('textarea').element.value).toBe('Observação DEMONSTRATIVA')
  confirm.mockRestore()
})

it('NC: a base da edição é a de quando ela abriu, mesmo com a lista relida no meio', async () => {
  const nc = (probable_cause: string | null) => ({ id: 'nc', title: 'NC DEMONSTRATIVA', status: 'open', severity: 'medium',
    origin: 'inspection_visit', wbs_node_id: null, inspection_id: null, responsible_id: null, corrective_action: null,
    description: null, due_on: null, visible_to_client: false, probable_cause, created_at: '2026-12-01T10:00:00Z' })
  view.unmount()
  api.listNonconformities.mockResolvedValue([nc(null)])
  view = mount(QualityView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  await button('Editar NC').trigger('click')
  // Outra pessoa grava a causa; uma ação nesta tela relê a lista com a edição aberta.
  api.listNonconformities.mockResolvedValue([nc('Causa da outra pessoa')])
  await button('Iniciar correção').trigger('click')
  await flushPromises()
  await button('Salvar alterações').element.closest('form')!.dispatchEvent(new Event('submit'))
  await flushPromises()
  expect(api.updateNonconformity).toHaveBeenCalledWith(expect.objectContaining({ probable_cause: null }),
    expect.objectContaining({ probable_cause: null }))
  api.listNonconformities.mockResolvedValue([])
})

it.each([['ação rápida', false], ['edição aberta', true]])('NC (%s): status que falha depois de gravar; a nova tentativa parte do gravado e grava o valor novo', async (_, editing) => {
  const nc = { id: 'nc', title: 'NC DEMONSTRATIVA', status: 'awaiting_reinspection', severity: 'medium', origin: 'inspection_visit',
    wbs_node_id: null, inspection_id: null, responsible_id: null, corrective_action: null, description: null, due_on: null,
    visible_to_client: false, probable_cause: null, created_at: '2026-12-01T10:00:00Z' }
  view.unmount()
  api.listNonconformities.mockResolvedValue([nc])
  view = mount(QualityView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  api.updateNonconformity.mockReset()
  // A base é um objeto que a tela atualiza depois: copia o que chegou em cada chamada.
  const calls: unknown[][] = []
  api.updateNonconformity.mockImplementation(async (base: object, patch: object) => { calls.push([{ ...base }, { ...patch }]) })
  if (editing) await button('Editar NC').trigger('click')
  api.changeNcStatus.mockRejectedValue(new Error('sem rede'))
  const action = actionField
  for (const value of ['Primeira ação', 'Segunda ação']) {
    await action().setValue(value)
    await button('Marcar resolvida').trigger('click')
    await flushPromises()
  }
  expect(calls).toHaveLength(2)
  expect(calls[1]).toMatchObject([{ corrective_action: 'Primeira ação' }, { corrective_action: 'Segunda ação' }])
  api.listNonconformities.mockResolvedValue([])
})

// NC sozinha na tela, com as chamadas de gravação copiadas na hora (a base é atualizada depois).
async function openNc(status: string, corrective_action: string | null = null) {
  const nc = { id: 'nc', title: 'NC DEMONSTRATIVA', status, severity: 'medium', origin: 'inspection_visit', wbs_node_id: null,
    inspection_id: null, responsible_id: null, corrective_action, description: null, due_on: null,
    visible_to_client: false, probable_cause: null, created_at: '2026-12-01T10:00:00Z' }
  view.unmount()
  api.listNonconformities.mockResolvedValue([nc])
  view = mount(QualityView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const patches: unknown[] = []
  api.updateNonconformity.mockReset()
  api.updateNonconformity.mockImplementation(async (_: object, patch: object) => { patches.push({ ...patch }) })
  api.changeNcStatus.mockReset()
  api.changeNcStatus.mockResolvedValue(undefined)
  const action = actionField
  return { action, patches }
}

it.each([['ação rápida', false], ['edição aberta', true]])('NC (%s): avançar o status sem gravar o texto não o descarta', async (_, editing) => {
  const { action, patches } = await openNc('open')
  if (editing) await button('Editar NC').trigger('click')
  await action().setValue('Ação digitada')
  await view.findAll('button').find((b) => b.text().startsWith('Passar para'))!.trigger('click')
  await flushPromises()
  expect(api.changeNcStatus).toHaveBeenCalledOnce()
  expect(patches).toEqual([])
  expect(action().element.value).toBe('Ação digitada')
  expect(hasUnsavedEdits()).toBe(true)
  api.listNonconformities.mockResolvedValue([])
})

it('NC (ação rápida): voltar ao texto original depois da falha grava o original', async () => {
  const { action, patches } = await openNc('awaiting_reinspection', 'Texto original')
  api.changeNcStatus.mockRejectedValueOnce(new Error('sem rede'))
  // A falha deixa "Texto A" gravado; a lista na tela ainda mostra o original, para o qual a pessoa volta.
  for (const value of ['Texto A', 'Texto original']) {
    await action().setValue(value)
    await button('Marcar resolvida').trigger('click')
    await flushPromises()
  }
  expect(patches).toEqual([{ corrective_action: 'Texto A' }, { corrective_action: 'Texto original' }])
  api.listNonconformities.mockResolvedValue([])
})

it('FVS: aceitar a pergunta fecha a ficha; sem nada digitado fecha sem perguntar', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  await view.get('input[value="conforming"]').setValue(true)
  await button('Fechar ficha').trigger('click')
  expect(view.find('input[type="radio"]').exists()).toBe(false)
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  await button('Fechar ficha').trigger('click')
  expect(view.find('input[type="radio"]').exists()).toBe(false)
  expect(confirm).toHaveBeenCalledOnce()
  confirm.mockRestore()
})

it('NC: resolver com a ação rápida igual à base não deixa pendência', async () => {
  const { action, patches } = await openNc('awaiting_reinspection', 'Texto original')
  await action().setValue('Texto original ')
  await button('Marcar resolvida').trigger('click')
  await flushPromises()
  expect(patches).toEqual([])
  expect(hasUnsavedEdits()).toBe(false)
  api.listNonconformities.mockResolvedValue([])
})

it.each([
  ['Cancelar NC', 'open', false], ['Cancelar NC', 'open', true], ['Cancelar NC', 'resolved', false], ['Encerrar', 'resolved', false], ['Encerrar', 'resolved', true],
])('NC (%s, edição aberta: %s/%s): com texto não gravado pergunta antes; aceitar limpa o texto', async (label, status, editing) => {
  const { action } = await openNc(status as string)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  if (editing) await button('Editar NC').trigger('click')
  await action().setValue('Ação digitada')
  const reason = () => view.findAll('label').find((l) => l.text().startsWith('Motivo'))!.get('input')
  await reason().setValue('Motivo DEMONSTRATIVO')
  await button(label as string).trigger('click')
  await flushPromises()
  expect(confirm).toHaveBeenCalledExactlyOnceWith(LEAVE_MESSAGE)
  expect(api.changeNcStatus).not.toHaveBeenCalled()
  expect(action().element.value).toBe('Ação digitada')

  confirm.mockReturnValue(true)
  await button(label as string).trigger('click')
  await flushPromises()
  expect(api.changeNcStatus).toHaveBeenCalledOnce()
  expect(action().element.value).toBe('')
  expect(hasUnsavedEdits()).toBe(false)
  confirm.mockRestore()
  api.listNonconformities.mockResolvedValue([])
})

it('NC: encerrar sem texto não gravado não pergunta nada', async () => {
  await openNc('resolved')
  const confirm = vi.spyOn(window, 'confirm')
  await view.findAll('label').find((l) => l.text().startsWith('Motivo'))!.get('input').setValue('Motivo DEMONSTRATIVO')
  await button('Encerrar').trigger('click')
  await flushPromises()
  expect(api.changeNcStatus).toHaveBeenCalledOnce()
  expect(confirm).not.toHaveBeenCalled()
  confirm.mockRestore()
  api.listNonconformities.mockResolvedValue([])
})

/** Conclui uma vez com a resposta perdida (a conclusão gravou) e devolve o campo de observações. */
async function concludedWithoutAnswer(result: 'Aprovar FVS' | 'Reprovar FVS' = 'Aprovar FVS') {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  await view.get('input[value="conforming"]').setValue(true)
  const notes = view.get('textarea')
  await notes.setValue('Primeira observação')
  api.saveAnswers.mockResolvedValueOnce(undefined)
  api.concludeInspection.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await button(result).trigger('click')
  await flushPromises()
  expect(api.concludeInspection).toHaveBeenCalledTimes(1)
  // A FVS já está concluída no servidor: novas respostas são recusadas.
  api.saveAnswers.mockRejectedValueOnce(Object.assign(new Error('FVS já concluída'), { code: '23514' }))
  api.inspectionStatus.mockResolvedValueOnce('approved')
  api.concludeInspection.mockResolvedValueOnce('hash')
  frozenAs('Primeira observação')
  return notes
}
/** O que o servidor congelou na conclusão: a resposta do item 1 e estas observações e motivo. */
function frozenAs(notes: string | null, reason: string | null = null) {
  api.getInspectionDetail.mockResolvedValue({ payload: { notes, reason, answers: [
    { position: 1, item_id: 'i1', text: 'Item DEMONSTRATIVO', required: true, answer: 'conforming', justification: null },
  ] } })
}
/** Motivo da conclusão (o mesmo campo vale para aprovar e reprovar). */
const reasonField = () => view.findAll('label').find((l) => l.text().startsWith('Motivo'))!.get('input')

it('conclusão gravada sem resposta e texto mudado depois: avisa, não diz registrada e mantém o digitado', async () => {
  const notes = await concludedWithoutAnswer()
  await notes.setValue('Primeira observação, corrigida depois')
  await button('Aprovar FVS').trigger('click')
  await flushPromises()
  expect(view.text()).toContain('já foi concluída com um texto diferente do que está na tela')
  expect(view.text()).not.toContain('FVS aprovada e registrada')
  expect(api.concludeInspection).toHaveBeenCalledTimes(1)
  expect((view.get('textarea').element as HTMLTextAreaElement).value).toBe('Primeira observação, corrigida depois')
})

it('conclusão gravada sem resposta e nada mudado: repetir fecha a ficha como registrada', async () => {
  await concludedWithoutAnswer()
  await button('Aprovar FVS').trigger('click')
  await flushPromises()
  expect(api.concludeInspection).toHaveBeenCalledTimes(2)
  expect(view.text()).toContain('FVS aprovada e registrada')
  expect(view.find('textarea').exists()).toBe(false)
})

it('aprovação gravada sem resposta e depois reprovar: recusa como antes', async () => {
  const notes = await concludedWithoutAnswer()
  await view.get('input[value="non_conforming"]').setValue(true)
  for (const field of view.findAll('textarea, input:not([type]), input[type="text"]')) {
    if (field.element !== notes.element) await field.setValue('Motivo DEMONSTRATIVO')
  }
  await button('Reprovar FVS').trigger('click')
  await flushPromises()
  expect(view.find('[role="alert"]').text()).toContain('Esta FVS já está aprovada e isso não muda')
  expect(view.find('[role="alert"]').text()).toContain('não foi gravado')
  expect(view.text()).not.toContain('NC foi aberta')
  expect(api.concludeInspection).toHaveBeenCalledTimes(1)
  expect((notes.element as HTMLTextAreaElement).value).toBe('Primeira observação')
})

it('aprovação gravada sem resposta e só o motivo mudado depois: avisa e não diz registrada', async () => {
  await concludedWithoutAnswer()
  await reasonField().setValue('Motivo acrescentado depois')
  await button('Aprovar FVS').trigger('click')
  await flushPromises()
  expect(view.text()).toContain('já foi concluída com um texto diferente do que está na tela')
  expect(view.text()).not.toContain('FVS aprovada e registrada')
  expect(api.concludeInspection).toHaveBeenCalledTimes(1)
})

it('outra aba concluiu com outro texto depois da falha desta: repetir sem editar avisa em vez de confirmar', async () => {
  await concludedWithoutAnswer()
  frozenAs('Observação escrita na outra aba')
  await button('Aprovar FVS').trigger('click')
  await flushPromises()
  expect(view.text()).toContain('já foi concluída com um texto diferente do que está na tela')
  expect(view.text()).not.toContain('FVS aprovada e registrada')
  expect((view.get('textarea').element as HTMLTextAreaElement).value).toBe('Primeira observação')
})

it('reprovação gravada sem resposta e depois aprovar: diz que está reprovada e não grava', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  await view.get('input[value="non_conforming"]').setValue(true)
  for (const field of view.findAll('textarea, input:not([type]), input[type="text"]')) await field.setValue('Motivo DEMONSTRATIVO')
  api.saveAnswers.mockResolvedValueOnce(undefined)
  api.concludeInspection.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await button('Reprovar FVS').trigger('click')
  await flushPromises()
  expect(api.concludeInspection).toHaveBeenCalledTimes(1)
  // A reprovação já está gravada: respostas novas são recusadas e o status lido é "rejected".
  api.saveAnswers.mockRejectedValueOnce(Object.assign(new Error('FVS já concluída'), { code: '23514' }))
  api.inspectionStatus.mockResolvedValueOnce('rejected')
  await view.get('input[value="conforming"]').setValue(true)
  await button('Aprovar FVS').trigger('click')
  await flushPromises()
  expect(view.find('[role="alert"]').text()).toContain('Esta FVS já está reprovada e isso não muda')
  expect(view.find('[role="alert"]').text()).toContain('não foi gravado')
  expect(view.text()).not.toContain('FVS aprovada e registrada')
  expect(api.concludeInspection).toHaveBeenCalledTimes(1)
})

// Acessibilidade da tela de Qualidade (mesmo padrão do RDO): avisos em região viva que já existe, foco, nomes e alvos.
const remount = (attach = false) => {
  view.unmount()
  view = mount(QualityView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } },
    ...(attach ? { attachTo: document.body } : {}) })
  return flushPromises()
}

it('o aviso de sucesso entra numa região viva que já existia vazia', async () => {
  const regions = view.findAll('div[role="status"]').map((region) => region.element)
  expect(regions.length).toBeGreaterThan(0)
  expect(view.findAll('p[role="status"]')).toHaveLength(0)
  api.changeQualityStatus.mockResolvedValueOnce(undefined)
  await button('Iniciar correção').trigger('click')
  await flushPromises()
  const withNotice = view.findAll('div[role="status"]').find((region) => region.text().startsWith('Serviço:'))
  expect(withNotice).toBeTruthy()
  expect(regions).toContain(withNotice!.element)
})

it('depois de concluir a FVS o foco vai para o título do histórico', async () => {
  await remount(true)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  api.saveAnswers.mockResolvedValue(undefined)
  api.concludeInspection.mockResolvedValue(undefined)
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  await view.get('input[value="conforming"]').setValue(true)
  await button('Aprovar FVS').trigger('click')
  await flushPromises()
  expect(view.find('input[type="radio"]').exists()).toBe(false)
  expect(document.activeElement).toBe(view.get('#hist-title').element)
  confirm.mockRestore()
})

it('depois de reprovar ou descartar a FVS o foco vai para o título do histórico', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  api.saveAnswers.mockResolvedValue(undefined)
  api.concludeInspection.mockResolvedValue(undefined)
  api.discardInspection.mockResolvedValue(undefined)
  const draft = [{ id: 'fvs', wbs_node_id: 'a', template_version_id: 'v1', status: 'draft', created_by: 'eng', attempt: 1, notes: null, answers: [] }]
  for (const finish of ['reprovar', 'descartar']) {
    api.listInspections.mockResolvedValue(draft)
    await remount(true)
    await click('Continuar FVS')
    // Como no servidor: depois de reprovar ou descartar, o rascunho some e o botão que abriu a ficha deixa de existir.
    api.listInspections.mockResolvedValue([])
    await reasonField().setValue('Motivo DEMONSTRATIVO')
    if (finish === 'reprovar') {
      await view.get('input[value="non_conforming"]').setValue(true)
      await view.findAll('label').find((l) => l.text().startsWith('Descreva o problema'))!.get('input').setValue('Problema DEMONSTRATIVO')
    }
    await click(finish === 'reprovar' ? 'Reprovar FVS' : 'Descartar FVS')
    expect(view.find('#ficha-title').exists()).toBe(false)
    expect(document.activeElement).toBe(view.get('#hist-title').element)
  }
  confirm.mockRestore()
})

it('se concluir falha o foco não sai da ficha, e foco que já está em outro lugar não é movido', async () => {
  await remount(true)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  api.saveAnswers.mockResolvedValue(undefined)
  api.concludeInspection.mockRejectedValueOnce(new Error('Erro DEMONSTRATIVO'))
  await click('Continuar FVS')
  await view.get('input[value="conforming"]').setValue(true)
  await click('Aprovar FVS')
  expect(view.find('#ficha-title').exists()).toBe(true)
  expect(document.activeElement).not.toBe(view.get('#hist-title').element)
  let finish = () => {}
  api.concludeInspection.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve }))
  await button('Aprovar FVS').trigger('click')
  // Um campo de fora da tela (os da tela travam durante o envio e não aceitam foco): a pessoa foi para outro lugar da página.
  const elsewhere = document.body.appendChild(document.createElement('input'))
  elsewhere.focus()
  finish()
  await flushPromises()
  expect(view.find('#ficha-title').exists()).toBe(false)
  expect(document.activeElement).toBe(elsewhere)
  elsewhere.remove()
  confirm.mockRestore()
})

it('botões repetidos têm nome distinto: dizem o serviço, a ficha ou a NC', async () => {
  const nc = (id: string) => ({
    id, title: `NC ${id} DEMONSTRATIVA`, description: null, severity: 'medium', probable_cause: null, corrective_action: null,
    responsible_id: null, due_on: null, visible_to_client: false, status: 'open', wbs_node_id: null, inspection_id: null,
    origin: 'inspection_visit', created_by: 'eng', created_at: '2026-12-01T10:00:00Z',
  })
  const done = (id: string, attempt: number) => ({ id, wbs_node_id: 'a', template_version_id: 'v1', status: 'approved', created_by: 'eng',
    attempt, notes: null, answers: [], reason: null, content_hash: null, result_at: '2026-12-02T10:00:00Z' })
  api.listServices.mockResolvedValue([service('a', 'awaiting_inspection'), service('b', 'rejected'), service('c', 'rejected'),
    service('d', 'awaiting_inspection'), service('e', 'awaiting_inspection'), service('f', 'awaiting_inspection')])
  api.listInspections.mockResolvedValue([{ id: 'fvs', wbs_node_id: 'a', template_version_id: 'v1', status: 'draft', created_by: 'eng',
    attempt: 3, notes: null, answers: [] }, { id: 'fvs2', wbs_node_id: 'f', template_version_id: 'v1', status: 'draft',
    created_by: 'outra', attempt: 1, notes: null, answers: [] }, done('h1', 1), done('h2', 2)])
  api.listNonconformities.mockResolvedValueOnce([nc('um'), nc('dois')])
  await remount()
  const groups = new Map<string, string[]>()
  for (const item of view.findAll('button')) groups.set(item.text(), [...(groups.get(item.text()) ?? []), item.attributes('aria-label') ?? ''])
  const repeated = [...groups].filter(([, labels]) => labels.length > 1)
  expect(repeated.map(([text]) => text)).toEqual(expect.arrayContaining(['Iniciar correção', 'Ver FVS', 'Editar NC', 'Salvar ação']))
  for (const [text, labels] of repeated) {
    expect(new Set(labels).size).toBe(labels.length)
    expect(labels.every((label) => label.startsWith(text))).toBe(true)
  }
  // O nome acessível começa pelo texto visível (inclusive "Ver FVS em andamento", que só aparece para quem gerencia).
  expect(view.findAll('button').some((item) => item.text() === 'Ver FVS em andamento')).toBe(true)
  for (const item of view.findAll('button[aria-label]')) expect(item.attributes('aria-label')!.startsWith(item.text())).toBe(true)
  // Os quatro campos repetidos também.
  for (const selector of ['select[aria-label^="Modelo da FVS"]', 'input[aria-label^="Observação (opcional)"]',
    'input[aria-label^="Ação corretiva"]', 'input[aria-label^="Motivo"]']) {
    const labels = view.findAll(selector).map((field) => field.attributes('aria-label'))
    expect(labels.length).toBeGreaterThan(1)
    expect(new Set(labels).size).toBe(labels.length)
  }
  api.listNonconformities.mockResolvedValue([])
})

it('o erro entra numa região de alerta que já existia vazia', async () => {
  const region = view.get('div[role="alert"]')
  expect(region.text()).toBe('')
  expect(view.findAll('p[role="alert"]')).toHaveLength(0)
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  await button('Descartar FVS').trigger('click')
  await flushPromises()
  expect(view.get('div[role="alert"]').element).toBe(region.element)
  expect(region.text()).toContain('Escreva o motivo do descarte')
})

/** Um clique de verdade põe o foco no botão; o teste faz o mesmo antes de disparar o clique. */
async function click(label: string) {
  const target = button(label)
  ;(target.element as HTMLElement).focus()
  await target.trigger('click')
  await flushPromises()
}
const doneInspection = { id: 'h1', wbs_node_id: 'a', template_version_id: 'v1', status: 'approved', created_by: 'eng', attempt: 1, notes: null,
  answers: [], reason: null, content_hash: null, result_at: '2026-12-02T10:00:00Z' }

it('abrir a ficha leva o foco ao título dela', async () => {
  await remount(true)
  await click('Continuar FVS')
  expect(document.activeElement).toBe(view.get('#ficha-title').element)
})

it('fechar a ficha devolve o foco ao botão que a abriu', async () => {
  await remount(true)
  await click('Continuar FVS')
  const opener = button('Continuar FVS').element
  await button('Fechar ficha').trigger('click')
  await flushPromises()
  expect(view.find('#ficha-title').exists()).toBe(false)
  expect(document.activeElement).toBe(opener)
})

it('abrir a consulta leva o foco ao título dela, e fechar devolve o foco ao botão "Ver FVS"', async () => {
  api.listInspections.mockResolvedValue([doneInspection])
  api.getInspectionDetail.mockResolvedValue({ ...doneInspection, payload: { notes: null, reason: null, answers: [], photos: [] } })
  await remount(true)
  await click('Ver FVS')
  expect(document.activeElement).toBe(view.get('#hist-detail-title').element)
  const opener = button('Ver FVS').element
  await button('Fechar consulta').trigger('click')
  await flushPromises()
  expect(view.find('#hist-detail-title').exists()).toBe(false)
  expect(document.activeElement).toBe(opener)
})

it('rádios e caixas de marcar usam o alvo de toque de 44 px (.check)', async () => {
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  await button('Registrar NC').trigger('click')
  await flushPromises()
  const radios = view.findAll('input[type="radio"]')
  const boxes = view.findAll('input[type="checkbox"]')
  expect(radios.length).toBeGreaterThan(0)
  expect(boxes.length).toBeGreaterThan(0)
  expect([...radios, ...boxes].every((input) => input.element.closest('label')?.classList.contains('check'))).toBe(true)
})

it('se a nova consulta falha, o foco não vai ao título da consulta antiga e o erro aparece', async () => {
  api.listInspections.mockResolvedValue([doneInspection, { ...doneInspection, id: 'h2', attempt: 2 }])
  api.getInspectionDetail.mockResolvedValueOnce({ ...doneInspection, payload: { notes: null, reason: null, answers: [], photos: [] } })
  api.getInspectionDetail.mockRejectedValueOnce(new Error('Erro DEMONSTRATIVO'))
  await remount(true)
  const opener = () => view.findAll('button').filter((b) => b.text() === 'Ver FVS')
  ;(opener()[0]!.element as HTMLElement).focus()
  await opener()[0]!.trigger('click')
  await flushPromises()
  expect(document.activeElement).toBe(view.get('#hist-detail-title').element)
  ;(opener()[1]!.element as HTMLElement).focus()
  await opener()[1]!.trigger('click')
  await flushPromises()
  expect(view.get('div[role="alert"]').text()).toContain('Erro DEMONSTRATIVO')
  expect(document.activeElement).not.toBe(view.find('#hist-detail-title').element)
})

it('o título da ficha aponta para o aviso da NC que impede aprovar, quando ele existe', async () => {
  const blocking = { id: 'nc', title: 'NC DEMONSTRATIVA', description: null, severity: 'medium', probable_cause: null,
    corrective_action: null, responsible_id: null, due_on: null, visible_to_client: false, status: 'open', wbs_node_id: 'a',
    inspection_id: null, origin: 'fvs', created_by: 'eng', created_at: '2026-12-01T10:00:00Z' }
  api.listNonconformities.mockResolvedValueOnce([blocking])
  await remount()
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  expect(view.get('#ficha-title').attributes('aria-describedby')).toBe('ficha-aviso')
  expect(view.get('#ficha-aviso').text()).toContain('NC DEMONSTRATIVA')
  await remount()
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  expect(view.get('#ficha-title').attributes('aria-describedby')).toBeUndefined()
  expect(view.find('#ficha-aviso').exists()).toBe(false)
})


// US-28: NC de gravidade alta ou crítica oculta do cliente: o sistema alerta sobre o dever de informar.
it.each([['high', false, true], ['critical', false, true], ['high', true, false], ['medium', false, false], ['low', false, false]])(
  'US-28: NC de gravidade %s, visível ao cliente %s: aviso de gravidade alta e oculta = %s', async (severity, visible, avisa) => {
    view.unmount()
    api.listNonconformities.mockResolvedValue([{ id: 'nc', title: 'NC DEMONSTRATIVA', description: null, severity, probable_cause: null,
      corrective_action: null, responsible_id: null, due_on: null, visible_to_client: visible, status: 'open', wbs_node_id: null,
      inspection_id: null, origin: 'inspection_visit', created_by: 'eng', created_at: '2026-12-01T10:00:00Z' }])
    view = mount(QualityView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
    await flushPromises()
    expect(view.text().includes('Gravidade alta e oculta do cliente: avalie informar')).toBe(avisa)
    api.listNonconformities.mockResolvedValue([])
  })

it('campos de texto da FVS e da NC têm o limite que o banco aceita', async () => {
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  expect(view.get('textarea').attributes('maxlength')).toBe('2000')
  const motivo = view.findAll('label').find((l) => l.text().startsWith('Motivo (obrigatório'))!
  expect(motivo.get('input').attributes('maxlength')).toBe('1000')
  // Todo campo de texto da ficha tem limite (o teste falha se um campo novo ou esquecido ficar sem maxlength).
  await view.get('input[value="non_conforming"]').setValue(true)
  const texto = 'input:not([type="radio"]):not([type="checkbox"]):not([type="date"]):not([type="file"]):not([type="hidden"]), textarea'
  const semLimite = view.findAll(texto).filter((campo) => !campo.attributes('maxlength')).map((campo) => campo.attributes('aria-label') ?? campo.element.parentElement?.textContent?.trim().slice(0, 40))
  expect(semLimite).toEqual([])
  expect(view.findAll(texto).length).toBeGreaterThan(2)
})

it('motivo da NC de FVS deixa 101 caracteres para a linha que o banco acrescenta ao resolver; o das outras NC usa os 1000', async () => {
  view.unmount()
  const nc = (id: string, origin: string) => ({
    id, title: `NC ${id} DEMONSTRATIVA`, description: null, severity: 'medium', probable_cause: null, corrective_action: null,
    responsible_id: null, due_on: null, visible_to_client: false, status: 'open', wbs_node_id: null, inspection_id: null,
    origin, created_by: 'eng', created_at: '2026-12-01T10:00:00Z',
  })
  api.listNonconformities.mockResolvedValue([nc('fvs', 'fvs'), nc('visita', 'inspection_visit')])
  view = mount(QualityView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const limite = (titulo: string) => view.get(`input[aria-label="Motivo: ${titulo}"]`).attributes('maxlength')
  expect(limite('NC fvs DEMONSTRATIVA')).toBe('899')
  expect(limite('NC visita DEMONSTRATIVA')).toBe('1000')
  api.listNonconformities.mockResolvedValue([])
})

const ncRow = (id: string, title: string) => ({ id, title, description: null, severity: 'medium', probable_cause: null, corrective_action: null,
  responsible_id: null, due_on: null, visible_to_client: false, status: 'open', wbs_node_id: null, inspection_id: null,
  origin: 'inspection_visit', created_by: 'eng', created_at: '2026-12-01T10:00:00Z' })

async function lostThenResend(titleBack: string, titleNow: string) {
  let sentId = ''
  api.createNonconformity.mockReset()
  api.createNonconformity.mockImplementationOnce(async (_p: string, _f: unknown, id: string) => { sentId = id; throw new Error('Failed to fetch') })
    .mockImplementationOnce(async (_p: string, _f: unknown, id: string) => id)
  await button('Registrar NC').trigger('click')
  const titleField = () => view.findAll('label').find((l) => l.text().startsWith('Título'))!.get<HTMLInputElement>('input')
  await titleField().setValue(titleBack)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(sentId).not.toBe('')
  // O servidor gravou a primeira: a releitura traz a NC com o título do primeiro envio.
  api.listNonconformities.mockResolvedValue([ncRow(sentId, titleBack)])
  await titleField().setValue(titleNow)
  await view.get('form').trigger('submit')
  await flushPromises()
  return { sentId, titleField }
}

it('NC: resposta perdida e título corrigido antes de reenviar: mantém o formulário e avisa que a NC ficou com os dados do primeiro envio', async () => {
  const { sentId, titleField } = await lostThenResend('Título do primeiro envio DEMONSTRATIVO', 'Título corrigido DEMONSTRATIVO')
  expect(api.createNonconformity).toHaveBeenCalledTimes(2)
  expect(view.find('form').exists()).toBe(true)
  expect(titleField().element.value).toBe('Título corrigido DEMONSTRATIVO')
  const aviso = view.text()
  expect(aviso).toContain('já tinha sido registrada')
  expect(aviso).toContain('primeiro envio')
  expect(aviso).not.toContain('NC registrada.')
  expect(sentId).not.toBe('')
  api.listNonconformities.mockResolvedValue([])
})

it('NC: resposta perdida e reenvio igual: "NC registrada." e o formulário fecha, como antes', async () => {
  await lostThenResend('Mesmo título DEMONSTRATIVO', 'Mesmo título DEMONSTRATIVO')
  expect(view.text()).toContain('NC registrada.')
  expect(view.find('form').exists()).toBe(false)
  api.listNonconformities.mockResolvedValue([])
})
