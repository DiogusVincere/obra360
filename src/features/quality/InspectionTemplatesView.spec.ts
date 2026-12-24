import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LEAVE_MESSAGE } from '@/shared/lib/unsavedEdits'
import InspectionTemplatesView from './InspectionTemplatesView.vue'

const api = vi.hoisted(() => ({
  qualityAccess: vi.fn(async () => ({ manager: true })), listTemplates: vi.fn(),
  createTemplate: vi.fn(async () => 'novo'), archiveTemplate: vi.fn(), saveTemplateDraft: vi.fn(), publishTemplate: vi.fn(),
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

// Banco de mentira: cada gravação muda a data do rascunho, e a gravação só vale sobre a data atual.
async function openDraft() {
  const server = { at: 'v1', items: [{ position: 1, text: 'Item gravado', required: true, requires_photo: false }] }
  api.listTemplates.mockImplementation(async () => [{ ...template('um'),
    versions: [{ id: 'd', version: 1, published_at: null, updated_at: server.at, items: server.items }] }])
  api.saveTemplateDraft.mockReset()
  api.saveTemplateDraft.mockImplementation(async (_: string, items: typeof server.items, base: string) => {
    if (base !== server.at) throw new Error('O rascunho foi alterado por outra pessoa.')
    server.items = items.map((item, i) => ({ ...item, position: i + 1 }))
    server.at += '+'
  })
  api.publishTemplate.mockReset()
  view.unmount()
  view = mount(InspectionTemplatesView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  await all('Editar itens')[0]!.trigger('click')
  const publish = async () => { await all('Publicar versão')[0]!.trigger('click'); await flushPromises() }
  return { server, publish }
}

it('publicação que falha depois de salvar: a tentativa seguinte grava o que mudou e publica', async () => {
  const { server, publish } = await openDraft()
  api.publishTemplate.mockRejectedValueOnce(new Error('sem rede'))
  await item().setValue('Item novo')
  await publish()
  expect(view.get('[role="alert"]').text()).toContain('sem rede')
  expect(view.text()).not.toContain('Rascunho salvo')

  await item().setValue('Item corrigido')
  api.publishTemplate.mockResolvedValue(1)
  await publish()
  expect(server.items[0]!.text).toBe('Item corrigido')
  expect(view.text()).toContain('Versão 1 publicada')
})

it('mudança de outra pessoa continua recusada, sem publicar e sem perder o digitado', async () => {
  const { server, publish } = await openDraft()
  server.at = 'outra pessoa'
  await item().setValue('Item novo')
  await publish()
  expect(view.get('[role="alert"]').text()).toContain('alterado por outra pessoa')
  expect(api.publishTemplate).not.toHaveBeenCalled()
  expect(item().element.value).toBe('Item novo')
})

it('modelo com 100 itens: não deixa adicionar o 101º e diz o limite', async () => {
  await all('Editar itens')[0]!.trigger('click')
  const adicionar = () => all('Adicionar item')[0]!
  for (let i = 0; i < 100 && !(adicionar().element as HTMLButtonElement).disabled; i++) await adicionar().trigger('click')
  expect((adicionar().element as HTMLButtonElement).disabled).toBe(true)
  expect(view.findAll('input[maxlength="500"]')).toHaveLength(100)
  expect(view.text()).toContain('no máximo 100 itens')
  // O botão desabilitado aponta para o texto que explica o limite.
  expect(adicionar().attributes('aria-describedby')).toBe('limite-itens')
  expect(view.get('#limite-itens').text()).toContain('no máximo 100 itens')
})

it('falha ao carregar: mostra o erro e não diz que não há modelos', async () => {
  view.unmount()
  api.listTemplates.mockRejectedValue(new TypeError('Failed to fetch'))
  view = mount(InspectionTemplatesView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  expect(view.get('[role="alert"]').text()).not.toBe('')
  expect(view.text()).not.toContain('Nenhum modelo cadastrado')
})

it('modelo criado e a lista não recarregou: diz que a lista não foi atualizada e não afirma que não há modelos', async () => {
  view.unmount()
  api.listTemplates.mockResolvedValueOnce([])
  view = mount(InspectionTemplatesView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  expect(view.text()).toContain('Nenhum modelo cadastrado')
  api.listTemplates.mockRejectedValue(new TypeError('Failed to fetch'))
  const form = view.findAll('form').find((f) => f.text().includes('Criar modelo'))!
  await form.get('input').setValue('Modelo novo DEMONSTRATIVO')
  await form.trigger('submit')
  await flushPromises()
  expect(view.text()).toContain('A lista não foi atualizada')
  expect(view.text()).not.toContain('Nenhum modelo cadastrado')
})

// US-25: modelos-exemplo exibem o selo "Sugestão — validar com o RT"; os da empresa não.
it('US-25: só o modelo de exemplo traz o selo "Sugestão — validar com o RT"', async () => {
  view.unmount()
  api.listTemplates.mockResolvedValue([{ ...template('exemplo'), is_demo: true }, { ...template('proprio'), is_demo: false }])
  view = mount(InspectionTemplatesView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const linha = (nome: string) => view.findAll('li').find((li) => li.text().includes(nome))!
  expect(linha('Modelo exemplo DEMONSTRATIVO').text()).toContain('Sugestão — validar com o RT')
  expect(linha('Modelo proprio DEMONSTRATIVO').text()).not.toContain('Sugestão — validar com o RT')
})
