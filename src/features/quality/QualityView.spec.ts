import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import QualityView from './QualityView.vue'

const api = vi.hoisted(() => ({
  qualityAccess: vi.fn(async () => ({ userId: 'eng', manager: true, field: false, canValidate: true })),
  listServices: vi.fn(), listInspections: vi.fn(), listTemplates: vi.fn(),
  listNonconformities: vi.fn(async (): Promise<unknown[]> => []), listNcPhotos: vi.fn(async () => []), listInspectionPhotos: vi.fn(async () => []),
  listResponsibles: vi.fn(async () => []), saveAnswers: vi.fn(), changeQualityStatus: vi.fn(), updateNonconformity: vi.fn(),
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

beforeEach(async () => {
  api.saveAnswers.mockReset()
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
  const action = view.findAll('label').find((l) => l.text().startsWith('Ação corretiva'))!
  await action.get('input').setValue('Refazer DEMONSTRATIVO')
  expect(hasUnsavedEdits()).toBe(true)
  api.listNonconformities.mockResolvedValueOnce([nc('closed')])
  await button('Iniciar correção').trigger('click')
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(false)
})

it('ficha com resposta não salva: fechar pergunta, e "Continuar FVS" da mesma ficha não a recarrega', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  await view.get('input[value="conforming"]').setValue(true)
  const marked = () => view.find<HTMLInputElement>('input[value="conforming"]').element?.checked
  await button('Continuar FVS').trigger('click')
  expect(confirm).not.toHaveBeenCalled()
  expect(marked()).toBe(true)
  await button('Fechar ficha').trigger('click')
  expect(confirm).toHaveBeenCalledOnce()
  expect(marked()).toBe(true)
  confirm.mockReturnValue(true)
  await button('Fechar ficha').trigger('click')
  expect(view.find('input[type="radio"]').exists()).toBe(false)
  // Sem alteração, fecha direto.
  await button('Continuar FVS').trigger('click')
  await flushPromises()
  await button('Fechar ficha').trigger('click')
  expect(view.find('input[type="radio"]').exists()).toBe(false)
  expect(confirm).toHaveBeenCalledTimes(2)
  confirm.mockRestore()
})

it('abrir outra ficha com resposta não salva pergunta antes', async () => {
  const draft = (id: string, node: string) => ({ id, wbs_node_id: node, template_version_id: 'v1', status: 'draft', created_by: 'eng',
    attempt: 1, notes: null, answers: [] })
  api.listServices.mockResolvedValue([service('a', 'awaiting_inspection'), service('c', 'awaiting_inspection')])
  api.listInspections.mockResolvedValue([draft('fvs', 'a'), draft('outra', 'c')])
  view.unmount()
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

it('editar NC compara com a NC de quando a edição abriu, mesmo com a lista relida no meio', async () => {
  const nc = (probable_cause: string | null) => ({ id: 'nc', title: 'NC DEMONSTRATIVA', status: 'open', severity: 'medium',
    origin: 'inspection_visit', wbs_node_id: null, responsible_id: null, corrective_action: null, description: null, due_on: null,
    visible_to_client: false, probable_cause, created_at: '2026-12-01T10:00:00Z' })
  api.listNonconformities.mockResolvedValue([nc(null)])
  view.unmount()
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
