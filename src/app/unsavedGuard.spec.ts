import 'fake-indexeddb/auto'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from 'vitest'
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router'
import { resetTransitionForTests, switching } from '@/features/auth/transition'
import ClientsView from '@/features/clients/ClientsView.vue'
import DailyReportView from '@/features/daily-reports/DailyReportView.vue'
import { confirmLeave, LEAVE_MESSAGE, warnBeforeUnload } from './unsavedGuard'

vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: true, manageUsers: true }) }))
vi.mock('@/features/daily-reports/RdoPdfExport.vue', () => ({ default: { render: () => null } }))
vi.mock('@/features/daily-reports/api', () => ({
  addAddendum: vi.fn(), closeReport: vi.fn(), listReportDates: async () => [],
  canSendPhotos: async () => true, listServiceOptions: async () => [],
  readProject: async () => ({ name: 'Obra DEMONSTRATIVA', status: 'in_progress', archived_at: null }),
  readReport: async () => ({ report: null, workforce: [], equipment: [], services: [], photos: [], addenda: [], suggestedFrom: null }),
}))
vi.mock('@/services/supabase', () => {
  const list: object = new Proxy({}, {
    get: (_, prop) => prop === 'then'
      ? (ok: (value: unknown) => unknown) => Promise.resolve({ data: [], count: 0, error: null }).then(ok)
      : () => list,
  })
  return { supabase: { from: () => list, rpc: vi.fn() } }
})

const loadOther = vi.fn(async () => ({ render: () => 'Outra tela' }))
let router: Router
let view: VueWrapper
let confirm: MockInstance<typeof window.confirm>

beforeEach(() => {
  resetTransitionForTests()
  loadOther.mockReset().mockResolvedValue({ render: () => 'Outra tela' })
  confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
})
afterEach(() => {
  view.unmount()
  resetTransitionForTests()
  vi.restoreAllMocks()
})

async function open(path: string) {
  router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/', component: { render: () => 'Início' } },
    { path: '/rdo', component: DailyReportView, props: { orgId: 'org', projectId: 'obra' } },
    { path: '/clientes', component: ClientsView, props: { orgId: 'org' } },
    { path: '/outra', component: loadOther },
  ] })
  router.beforeEach(confirmLeave)
  await router.push('/')
  await router.push(path)
  view = mount(RouterView, { global: { plugins: [router] } })
}
const button = (label: string) => view.findAll('button').find((b) => b.text() === label)!

async function openRdo() {
  await open('/rdo')
  await vi.waitFor(() => expect(button('Adicionar função')?.exists()).toBe(true))
}

it('RDO com edição: pergunta e, ao cancelar, mantém tela, texto e endereço', async () => {
  await openRdo()
  await button('Adicionar função').trigger('click')
  const role = view.get<HTMLInputElement>('input[list="rdo-workforce-roles"]')
  await role.setValue('Pedreiro DEMONSTRATIVO')

  await router.push('/outra')
  expect(confirm).toHaveBeenCalledExactlyOnceWith(LEAVE_MESSAGE)
  // A pergunta vem antes de baixar a outra tela.
  expect(loadOther).not.toHaveBeenCalled()
  expect(router.currentRoute.value.path).toBe('/rdo')
  expect(role.element.value).toBe('Pedreiro DEMONSTRATIVO')

  // Botão Voltar.
  router.back()
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(2))
  await flushPromises()
  expect(router.currentRoute.value.path).toBe('/rdo')
  expect(router.options.history.location).toBe('/rdo')
  expect(role.element.value).toBe('Pedreiro DEMONSTRATIVO')

  // Só a data na query: quem pergunta é o próprio RDO.
  await router.push('/rdo?x=1')
  expect(confirm).toHaveBeenCalledTimes(2)

  // Confirmou, mas o código da outra tela não baixou: a tela e o texto ficam.
  confirm.mockReturnValue(true)
  loadOther.mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
  await router.push('/outra').catch(() => undefined)
  expect(confirm).toHaveBeenCalledTimes(3)
  expect(role.element.value).toBe('Pedreiro DEMONSTRATIVO')

  await router.push('/outra')
  await flushPromises()
  expect(view.text()).toBe('Outra tela')
})

it('RDO: sem edição não pergunta; na troca de identidade também não', async () => {
  await openRdo()
  await router.push('/outra')
  expect(router.currentRoute.value.path).toBe('/outra')
  await router.push('/rdo')
  await vi.waitFor(() => expect(button('Adicionar função')?.exists()).toBe(true))
  await button('Adicionar função').trigger('click')
  switching.value = true
  await router.push('/')
  expect(router.currentRoute.value.path).toBe('/')
  expect(confirm).not.toHaveBeenCalled()
})

it('Clientes: cadastro digitado pergunta; depois de cancelar o cadastro, não', async () => {
  await open('/clientes')
  await vi.waitFor(() => expect(button('Novo cliente')?.exists()).toBe(true))
  await button('Novo cliente').trigger('click')
  await view.get('textarea').setValue('Observação DEMONSTRATIVA')
  await router.push('/outra')
  expect(confirm).toHaveBeenCalledOnce()
  expect(router.currentRoute.value.path).toBe('/clientes')
  expect(view.get<HTMLTextAreaElement>('textarea').element.value).toBe('Observação DEMONSTRATIVA')
  await button('Cancelar').trigger('click')
  await router.push('/outra')
  expect(confirm).toHaveBeenCalledOnce()
  expect(router.currentRoute.value.path).toBe('/outra')
})

it('Clientes: recarregar ou fechar com cadastro digitado faz o navegador perguntar; na troca de identidade, não', async () => {
  const asks = () => {
    const event = new Event('beforeunload', { cancelable: true })
    warnBeforeUnload(event as BeforeUnloadEvent)
    return event.defaultPrevented
  }
  await open('/clientes')
  await vi.waitFor(() => expect(button('Novo cliente')?.exists()).toBe(true))
  await button('Novo cliente').trigger('click')
  expect(asks()).toBe(false)
  await view.get('textarea').setValue('Observação DEMONSTRATIVA')
  expect(asks()).toBe(true)
  switching.value = true
  expect(asks()).toBe(false)
})
