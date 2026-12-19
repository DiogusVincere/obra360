import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import OrgHomeView from './OrgHomeView.vue'
import { getOrganization, myPermissions } from '@/features/organizations/api'

vi.mock('vue-router', () => ({ useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/offline/lazy', () => ({ startOfflineQueue: vi.fn(async () => undefined) }))
vi.mock('@/features/organizations/api', () => ({ getOrganization: vi.fn(), myPermissions: vi.fn() }))
vi.mock('@/features/projects/ProjectsList.vue', () => ({ default: { template: '<div />' } }))

const open = () => mount(OrgHomeView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: RouterLinkStub } } })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(myPermissions).mockResolvedValue({ memberId: 'm', role: 'admin', canManageUsers: true })
})

it('sem rede, mostra só o erro e deixa tentar de novo, sem dados que parecem vazios', async () => {
  vi.mocked(getOrganization).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce({ id: 'org', name: 'Construtora DEMONSTRATIVO', legal_name: null })
  const view = open()
  expect(view.text()).not.toContain('Razão social') // nem enquanto carrega
  expect(view.get('[role="status"]').text()).toBe('Carregando a empresa…')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('Sem conexão com o servidor')
  expect(view.text()).not.toMatch(/Razão social|Seu papel|suspenso/)

  await view.get('button').trigger('click')
  await flushPromises()
  expect(view.find('[role="alert"]').exists()).toBe(false)
  expect(view.text()).toContain('Construtora DEMONSTRATIVO')
  expect(view.text()).not.toContain('Carregando')
  expect(view.text()).toContain('Não informada')
})

it('empresa suspensa: mantém o aviso de acesso, sem razão social nem papel', async () => {
  vi.mocked(getOrganization).mockResolvedValue(null)
  const view = open()
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('suspenso')
  expect(view.text()).not.toMatch(/Razão social|Seu papel/)
})
