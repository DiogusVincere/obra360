import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { hasUnsavedEdits, LEAVE_MESSAGE } from '@/shared/lib/unsavedEdits'
import ClientsView from './ClientsView.vue'

const { rpc, search } = vi.hoisted(() => ({ rpc: vi.fn(), search: { error: null as Error | null, rows: [] as unknown[] } }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: true, manageUsers: true }) }))
vi.mock('@/services/supabase', () => {
  const list: object = new Proxy({}, {
    get: (_, prop) => prop === 'then'
      ? (ok: (value: unknown) => unknown) => Promise.resolve({ data: search.rows, count: search.rows.length, error: search.error }).then(ok)
      : () => list,
  })
  return { supabase: { from: () => list, rpc } }
})

it('cadastro digitado conta como não salvo até salvar ou cancelar', async () => {
  const view = mount(ClientsView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const button = (label: string) => view.findAll('button').find((b) => b.text() === label)!
  await button('Novo cliente').trigger('click')
  expect(hasUnsavedEdits()).toBe(false)
  await view.get('textarea').setValue('Observação DEMONSTRATIVA')
  expect(hasUnsavedEdits()).toBe(true)
  await button('Cancelar').trigger('click')
  expect(hasUnsavedEdits()).toBe(false)

  await button('Novo cliente').trigger('click')
  await view.get('section input').setValue('Cliente DEMONSTRATIVO')
  rpc.mockResolvedValueOnce({ error: new Error('Failed to fetch') })
  await view.get('section form').trigger('submit')
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(true)
  const firstSave = rpc.mock.lastCall
  expect(firstSave).toEqual(['save_client', expect.objectContaining({ p_new_client: expect.any(String) })])
  // Enquanto grava, o formulário trava: o que fosse digitado se perderia ao fechar.
  let finish: (value: unknown) => void = () => {}
  rpc.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  await view.get('section form').trigger('submit')
  expect(rpc.mock.lastCall).toEqual(firstSave)
  expect(view.get('section form').attributes('inert')).toBeDefined()
  finish({ error: null })
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(false)
  view.unmount()
})

it('dados mudados depois de perder a resposta trocam o cliente gravado no envio seguinte', async () => {
  const view = mount(ClientsView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  await view.findAll('button').find((b) => b.text() === 'Novo cliente')!.trigger('click')
  await view.get('section input').setValue('Cliente DEMONSTRATIVO')
  const submit = async (result: unknown) => {
    rpc.mockResolvedValueOnce(result)
    await view.get('section form').trigger('submit')
    await flushPromises()
  }
  await submit({ error: new Error('Failed to fetch') })
  const id = rpc.mock.lastCall![1].p_new_client
  await view.get('textarea').setValue('Observação DEMONSTRATIVA')
  await submit({ error: { code: '23505', message: 'Cliente indisponível.' } })
  expect(view.text()).toContain('já tinha sido gravado antes')
  expect(view.get('textarea').element.value).toBe('Observação DEMONSTRATIVA')
  await submit({ error: null })
  expect(rpc.mock.lastCall).toEqual(['save_client', expect.objectContaining({ p_client: id, p_notes: 'Observação DEMONSTRATIVA' })])
  view.unmount()
})

it('busca que falha mostra só o erro; a seguinte, que funciona, mostra só a lista vazia', async () => {
  search.error = new Error('Failed to fetch')
  const view = mount(ClientsView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  expect(view.text()).toContain('Sem conexão com o servidor.')
  expect(view.text()).not.toContain('Nenhum cliente encontrado.')

  search.error = null
  await view.get('input').setValue('DEMONSTRATIVO')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.text()).toContain('Nenhum cliente encontrado.')
  expect(view.text()).not.toContain('Sem conexão com o servidor.')
  view.unmount()
})

it('com texto aberto, editar outro cliente pergunta, e arquivar outro não fecha o formulário', async () => {
  const client = (id: string) => ({ id, name: `Cliente ${id} DEMONSTRATIVO`, person_type: 'PF', email: null, phone: null,
    notes: null, archived_at: null, profile_id: null, document_number_masked: null })
  search.rows = [client('um'), client('dois')]
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const view = mount(ClientsView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const all = (label: string) => view.findAll('button').filter((b) => b.text() === label)
  await all('Editar')[0]!.trigger('click')
  await view.get('textarea').setValue('digitado')
  await all('Editar')[1]!.trigger('click')
  expect(confirm).toHaveBeenCalledOnce()
  expect(view.get('textarea').element.value).toBe('digitado')
  await all('Arquivar')[1]!.trigger('click')
  await flushPromises()
  expect(view.get('textarea').element.value).toBe('digitado')
  expect(confirm).toHaveBeenCalledOnce()
  await all('Arquivar')[0]!.trigger('click')
  await flushPromises()
  expect(confirm).toHaveBeenLastCalledWith(LEAVE_MESSAGE)
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(view.get('textarea').element.value).toBe('digitado')
  confirm.mockReturnValue(true)
  await all('Arquivar')[0]!.trigger('click')
  await flushPromises()
  expect(view.find('textarea').exists()).toBe(false)
  confirm.mockRestore()
  search.rows = []
  view.unmount()
})

it('arquivar pelo teclado: a linha some e o foco vai para o título da lista (não para a busca, que abre o teclado)', async () => {
  const client = { id: 'um', name: 'Cliente um DEMONSTRATIVO', person_type: 'PF', email: null, phone: null, notes: null, archived_at: null, profile_id: null, document_number_masked: null }
  search.rows = [client]
  const view = mount(ClientsView, { props: { orgId: 'org' }, attachTo: document.body, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const botao = view.findAll('button').find((b) => b.text() === 'Arquivar')!
  ;(botao.element as HTMLButtonElement).focus()
  // Depois de arquivar, a lista recarregada não traz mais o cliente.
  search.rows = []
  await botao.trigger('click')
  await flushPromises()
  const head = view.findAll('h2').find((h) => h.text() === 'Lista de clientes')!
  expect(head.element).toBe(document.activeElement)
  expect(head.attributes('tabindex')).toBe('-1')
  view.unmount()
})

it('com "Mostrar arquivados" ligado, o título da lista diz que são os arquivados', async () => {
  const view = mount(ClientsView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const head = () => view.findAll('h2').map((h) => h.text())
  expect(head()).toContain('Lista de clientes')
  await view.get('input[type="checkbox"]').setValue(true)
  await flushPromises()
  expect(head()).toContain('Clientes arquivados')
  view.unmount()
})
