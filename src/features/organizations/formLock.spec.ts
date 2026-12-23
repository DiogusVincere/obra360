import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import CreateOrganizationView from './CreateOrganizationView.vue'
import ProfileView from './ProfileView.vue'

const api = vi.hoisted(() => ({
  getMyProfile: vi.fn(async () => ({ full_name: 'Pessoa DEMONSTRATIVA', professional_council: null, council_number: null, council_uf: null })),
  updateMyProfile: vi.fn(), createOrganization: vi.fn(), findJustCreatedOrganization: vi.fn(),
}))
vi.mock('./api', () => api)
const replace = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRouter: () => ({ replace }) }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('./LegalAcceptance.vue', () => ({
  default: { emits: ['change'], mounted(this: { $emit: (e: string, ids: string[]) => void }) { this.$emit('change', ['termo']) }, render: () => null },
}))

it.each([
  ['perfil', ProfileView, api.updateMyProfile],
  ['criar empresa', CreateOrganizationView, api.createOrganization],
])('%s: o formulário trava enquanto grava, e o que entra como salvo é o que foi enviado', async (_, screen, request) => {
  const view = mount(screen, { global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const form = () => view.get('form')
  await form().get('input').setValue('Nome DEMONSTRATIVO')
  expect(hasUnsavedEdits()).toBe(true)
  let finish: (value: unknown) => void = () => {}
  request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  await form().trigger('submit')
  expect(form().attributes('inert')).toBeDefined()
  finish('org')
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(false)
  expect(form().attributes('inert')).toBeUndefined()
  view.unmount()
})

async function criar(view: ReturnType<typeof mount>) {
  await view.get('#fullName').setValue('Pessoa DEMONSTRATIVA')
  await view.get('#name').setValue('Construtora DEMONSTRATIVO')
  await view.get('form').trigger('submit')
  await flushPromises()
}

it('criar empresa: resposta perdida e repetição vão para a empresa que já foi criada, sem criar outra', async () => {
  api.createOrganization.mockReset()
  api.findJustCreatedOrganization.mockReset()
  replace.mockReset()
  api.createOrganization.mockRejectedValueOnce(new Error('Failed to fetch'))
  const view = mount(CreateOrganizationView, { global: { stubs: { RouterLink: true } } })
  await flushPromises()
  await criar(view)
  expect(view.get('div[role="alert"]').text()).toContain('Sem conexão')
  api.findJustCreatedOrganization.mockResolvedValueOnce('org-ja-criada')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(api.findJustCreatedOrganization).toHaveBeenCalledWith('user', 'Construtora DEMONSTRATIVO', expect.any(String))
  expect(api.createOrganization).toHaveBeenCalledTimes(1)
  expect(replace).toHaveBeenCalledWith('/org/org-ja-criada/membros')
  view.unmount()
})

it('criar empresa: resposta perdida e nenhuma empresa encontrada: repete a criação; erro comum não confere', async () => {
  api.createOrganization.mockReset()
  api.findJustCreatedOrganization.mockReset()
  replace.mockReset()
  api.createOrganization.mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce('org-nova')
  api.findJustCreatedOrganization.mockResolvedValueOnce(null)
  const view = mount(CreateOrganizationView, { global: { stubs: { RouterLink: true } } })
  await flushPromises()
  await criar(view)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(api.createOrganization).toHaveBeenCalledTimes(2)
  expect(replace).toHaveBeenCalledWith('/org/org-nova/membros')
  view.unmount()

  api.createOrganization.mockReset()
  api.findJustCreatedOrganization.mockReset()
  api.createOrganization.mockRejectedValueOnce(new Error('Limite de empresas atingido')).mockResolvedValueOnce('org-x')
  const comum = mount(CreateOrganizationView, { global: { stubs: { RouterLink: true } } })
  await flushPromises()
  await criar(comum)
  await comum.get('form').trigger('submit')
  await flushPromises()
  expect(api.findJustCreatedOrganization).not.toHaveBeenCalled()
  comum.unmount()
})

it('criar empresa: se a conferência falha (sem rede), não cria outra e avisa', async () => {
  api.createOrganization.mockReset()
  api.findJustCreatedOrganization.mockReset()
  api.createOrganization.mockRejectedValueOnce(new Error('Failed to fetch'))
  api.findJustCreatedOrganization.mockRejectedValueOnce(new Error('Failed to fetch'))
  const view = mount(CreateOrganizationView, { global: { stubs: { RouterLink: true } } })
  await flushPromises()
  await criar(view)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(api.createOrganization).toHaveBeenCalledTimes(1)
  expect(view.get('div[role="alert"]').text()).toContain('já foi criada')
  view.unmount()
})
