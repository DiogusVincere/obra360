import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import HomeView from './HomeView.vue'
import { myMemberships } from '@/features/organizations/api'

const replace = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRouter: () => ({ replace }) }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/organizations/api', () => ({ myMemberships: vi.fn() }))

type Memberships = Awaited<ReturnType<typeof myMemberships>>
const engineer = [{ id: 'm', role: 'engineer', status: 'active', organization_id: 'org', organizations: { name: 'DEMONSTRATIVO' } }] as Memberships

beforeEach(() => { vi.resetAllMocks() })

it('sem rede, mostra o erro e deixa tentar de novo, sem sugerir criar empresa', async () => {
  vi.mocked(myMemberships).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(engineer)
  const view = mount(HomeView, { global: { stubs: { RouterLink: RouterLinkStub } } })
  await flushPromises()

  expect(view.get('[role="alert"]').text()).toContain('Sem conexão com o servidor')
  expect(view.text()).not.toContain('Carregando suas empresas')
  expect(view.text()).not.toContain('Criar empresa')
  expect(replace).not.toHaveBeenCalled()

  await view.get('button').trigger('click')
  await flushPromises()
  expect(view.find('[role="alert"]').exists()).toBe(false)
  expect(replace).toHaveBeenCalledWith('/org/org')
})

it('sem nenhuma empresa, continua oferecendo criar a primeira', async () => {
  vi.mocked(myMemberships).mockResolvedValue([])
  const view = mount(HomeView, { global: { stubs: { RouterLink: RouterLinkStub } } })
  await flushPromises()
  expect(view.text()).toContain('Criar empresa')
})
