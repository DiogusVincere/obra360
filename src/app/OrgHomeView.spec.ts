import 'fake-indexeddb/auto'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import OrgHomeView from './OrgHomeView.vue'
import { db } from '@/features/offline/db'
import SavedProjects from '@/features/offline/SavedProjects.vue'
import { getOrganization, myPermissions } from '@/features/organizations/api'

vi.mock('vue-router', () => ({ useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/offline/lazy', () => ({ startOfflineQueue: vi.fn(async () => undefined), noteCacheLoaded: vi.fn(), noteSyncLoaded: vi.fn() }))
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

it('sem acesso à empresa (suspensa, encerrada ou vínculo retirado): o aviso diz as três causas, sem razão social nem papel', async () => {
  vi.mocked(getOrganization).mockResolvedValue(null)
  const view = open()
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toMatch(/Você não tem acesso a esta empresa: ela pode estar suspensa ou encerrada, ou o seu vínculo pode ter sido retirado/)
  expect(view.text()).not.toMatch(/Razão social|Seu papel/)
})

it('falha de rede mostra só as obras guardadas desta empresa; recusa não mostra nenhuma', async () => {
  for (const org of ['org', 'outra']) {
    await db.cache.put({ key: `user:rdo:${org}:p1`, user_id: 'user', value: [{ name: `Obra de ${org}` }, { staff: true }, [], null], saved_at: new Date().toISOString() })
  }
  vi.mocked(getOrganization).mockRejectedValueOnce(new TypeError('Failed to fetch'))
  const view = open()
  await vi.waitFor(() => expect(view.text()).toContain('Obra de org'))
  expect(view.text()).not.toContain('Obra de outra')

  // A recusa vence a falha de rede da outra consulta.
  vi.mocked(getOrganization).mockRejectedValueOnce(new TypeError('Failed to fetch'))
  vi.mocked(myPermissions).mockRejectedValueOnce({ code: '42501', message: 'permission denied' })
  const refused = open()
  await flushPromises()
  expect(refused.find('[role="alert"]').exists()).toBe(true)
  expect(refused.findComponent(SavedProjects).exists()).toBe(false)
})
