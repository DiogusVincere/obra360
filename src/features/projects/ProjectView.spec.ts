// OFFLINE-03 (B9): "Voltar à obra" sem rede mostra o nome e os links que abrem com a cópia do aparelho.
import 'fake-indexeddb/auto'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import ProjectView from './ProjectView.vue'
import { workspaceAccess } from './access'
import { db } from '@/features/offline/db'
import SavedProjects from '@/features/offline/SavedProjects.vue'
import { OFFLINE_DB_NAME } from '@/features/offline/rawDb'

vi.mock('vue-router', () => ({ useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/services/supabase', () => ({ supabase: {} }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/offline/lazy', () => ({ noteCacheLoaded: vi.fn() }))
vi.mock('./access', () => ({ workspaceAccess: vi.fn() }))

const open = (projectId?: string) => mount(ProjectView, { props: { orgId: 'org', projectId }, global: { stubs: { RouterLink: RouterLinkStub } } })
const put = (key: string, value: unknown) => db.cache.put({ key, user_id: key.split(':')[0] as string, value, saved_at: new Date().toISOString() })
const offline = new TypeError('Failed to fetch')

beforeEach(async () => { vi.resetAllMocks(); await db.delete() })

it('sem rede: nome da obra, RDO e EAP, sem formulário nem obra de outra empresa ou pessoa', async () => {
  await db.open()
  await put('user:rdo:org:p1', [{ name: 'Obra DEMONSTRATIVA' }, { staff: true }, [], null])
  await put('user:wbs-access:org:p1', { found: true, name: 'Obra DEMONSTRATIVA' })
  await put('user:wbs-tree:org:p1', {})
  await put('user:rdo:org:p2', [{ name: 'Vizinha' }, { staff: true }, [], null])
  await put('user:rdo:outra:p1', [{ name: 'Outra empresa' }, { staff: true }, [], null])
  await put('bia:rdo:org:p1', [{ name: 'Da Bia' }, { staff: true }, [], null])
  vi.mocked(workspaceAccess).mockRejectedValue(offline)
  const view = open('p1')
  await vi.waitFor(() => expect(view.text()).toContain('Obra DEMONSTRATIVA'))
  expect(view.findAllComponents(RouterLinkStub).map((l) => l.props('to')))
    .toEqual(['/org/org', '/org/org/obras/p1/rdo', '/org/org/obras/p1/eap'])
  expect(view.text()).not.toMatch(/Vizinha|Outra empresa|Da Bia/)
  expect(view.find('form').exists()).toBe(false)
})

it('recusa mostra só o erro', async () => {
  await db.open()
  await put('user:rdo:org:p1', [{ name: 'Obra DEMONSTRATIVA' }, { staff: true }, [], null])
  vi.mocked(workspaceAccess).mockRejectedValue({ code: '42501', message: 'permission denied' })
  const view = open('p1')
  await flushPromises()
  expect(view.find('[role="alert"]').exists()).toBe(true)
  expect(view.findComponent(SavedProjects).exists()).toBe(false)
})

it('sem banco local, explica e não o cria; em "Nova obra", só o erro', async () => {
  vi.mocked(workspaceAccess).mockRejectedValue(offline)
  const view = open('p1')
  await vi.waitFor(() => expect(view.text()).toContain('Esta obra não está guardada neste aparelho.'))
  expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(OFFLINE_DB_NAME)

  const fresh = open()
  await flushPromises()
  expect(fresh.find('[role="alert"]').exists()).toBe(true)
  expect(fresh.findComponent(SavedProjects).exists()).toBe(false)
})
