import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LEAVE_MESSAGE } from '@/shared/lib/unsavedEdits'
import InspectionTemplatesView from './InspectionTemplatesView.vue'

const api = vi.hoisted(() => ({
  qualityAccess: vi.fn(async () => ({ manager: true })), listTemplates: vi.fn(),
  createTemplate: vi.fn(async () => 'novo'), archiveTemplate: vi.fn(),
}))
vi.mock('./api', async (original) => ({ ...await original<typeof import('./api')>(), ...api }))
vi.mock('@/services/supabase', () => ({ supabase: {} }))

const template = (id: string) => ({ id, name: `Modelo ${id} DEMONSTRATIVO`, category: null, archived_at: null, versions: [] })
let view: VueWrapper
const confirm = vi.fn<(message?: string) => boolean>()
const all = (label: string) => view.findAll('button').filter((b) => b.text() === label)
const item = () => view.find<HTMLInputElement>('input[maxlength="500"]')
const typed = async (answer: boolean) => {
  confirm.mockReturnValue(answer)
  await all('Editar itens')[0]!.trigger('click')
  await item().setValue('Item digitado DEMONSTRATIVO')
}

beforeEach(async () => {
  api.createTemplate.mockClear()
  api.archiveTemplate.mockClear()
  api.listTemplates.mockResolvedValue([template('um'), template('dois')])
  confirm.mockReset()
  vi.spyOn(window, 'confirm').mockImplementation(confirm)
  view = mount(InspectionTemplatesView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
})
afterEach(() => { view.unmount(); vi.restoreAllMocks() })

it('trocar de modelo com itens digitados pergunta; o mesmo modelo aberto não recarrega', async () => {
  await typed(false)
  await all('Editar itens')[0]!.trigger('click')
  expect(confirm).not.toHaveBeenCalled()
  expect(item().element.value).toBe('Item digitado DEMONSTRATIVO')
  await all('Editar itens')[1]!.trigger('click')
  expect(confirm).toHaveBeenCalledExactlyOnceWith(LEAVE_MESSAGE)
  expect(item().element.value).toBe('Item digitado DEMONSTRATIVO')
})

it('criar outro modelo pergunta antes de gravar: cancelar não cria e mantém o nome digitado', async () => {
  await typed(false)
  const name = view.findAll('form').at(-1)!.find('input')
  await name.setValue('Modelo novo DEMONSTRATIVO')
  await view.findAll('form').at(-1)!.trigger('submit')
  await flushPromises()
  expect(confirm).toHaveBeenCalledExactlyOnceWith(LEAVE_MESSAGE)
  expect(api.createTemplate).not.toHaveBeenCalled()
  expect((name.element as HTMLInputElement).value).toBe('Modelo novo DEMONSTRATIVO')
  expect(item().element.value).toBe('Item digitado DEMONSTRATIVO')
})

it('arquivar sempre confirma, e avisa quando há itens não salvos', async () => {
  await typed(false)
  await all('Arquivar modelo')[0]!.trigger('click')
  await flushPromises()
  expect(api.archiveTemplate).not.toHaveBeenCalled()
  expect(confirm.mock.calls[0]![0]).toContain('não há como restaurar pela tela. Os itens não salvos se perdem.')
  expect(item().element.value).toBe('Item digitado DEMONSTRATIVO')

  await item().setValue('')
  await all('Arquivar modelo')[0]!.trigger('click')
  expect(confirm.mock.calls[1]![0]).not.toContain('se perdem')
})

it('Fechar pergunta só com texto não salvo', async () => {
  await typed(false)
  await all('Fechar')[0]!.trigger('click')
  expect(item().element.value).toBe('Item digitado DEMONSTRATIVO')
  await item().setValue('')
  await all('Fechar')[0]!.trigger('click')
  expect(item().exists()).toBe(false)
  expect(confirm).toHaveBeenCalledOnce()
})
