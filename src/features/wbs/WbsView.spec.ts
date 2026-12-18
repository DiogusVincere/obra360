import 'fake-indexeddb/auto'
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '@/features/offline/db'
import WbsView from './WbsView.vue'

const answers = vi.hoisted(() => ({ link: null as unknown }))
vi.mock('@/services/supabase', () => {
  const query = (answer: () => unknown) => {
    const chain: Record<string, unknown> = {}
    for (const method of ['select', 'eq', 'is', 'order', 'retry', 'abortSignal']) chain[method] = () => chain
    chain.maybeSingle = async () => answer()
    return chain
  }
  return {
    supabase: {
      from: (table: string) => query(() => (table === 'project_members' ? answers.link
        : { data: { name: 'Obra DEMONSTRATIVA', status: 'in_progress', archived_at: null }, error: null })),
    },
  }
})
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: false, manageUsers: false }) }))
vi.mock('./api', async (original) => ({
  ...await original<typeof import('./api')>(),
  listWbs: async () => [{ id: 'servico', parent_id: null, kind: 'service', name: 'Alvenaria DEMONSTRATIVO', position: 1,
    weight: 1, op_status: 'in_progress', active: true, quality_status: 'not_applicable' }],
  getProgress: async () => ({ project: { physical: null, validated: null, weightsDefaulted: false }, byNode: new Map() }),
  listSnapshots: async () => [],
}))

const ALLOWED = { data: { can_update_services: true, can_publish: false }, error: null }
let view: VueWrapper

beforeEach(async () => { await db.cache.clear() })
afterEach(() => view?.unmount())

async function open(link: unknown) {
  view?.unmount()
  answers.link = link
  view = mount(WbsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
}
const photo = () => view.find('[data-testid="foto-rapida-servico"]').exists()
const savedAccess = async () => (await db.cache.get('user:wbs-access:org:obra'))?.value

it('falha de rede só no vínculo com a obra usa a permissão salva no aparelho e não a substitui', async () => {
  await open(ALLOWED)
  await vi.waitFor(() => expect(photo()).toBe(true))

  await open({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' } })
  await vi.waitFor(() => expect(photo()).toBe(true))
  expect(await savedAccess()).toMatchObject({ update: true })
})

it('erro do servidor no vínculo aparece na tela em vez de parecer falta de permissão', async () => {
  await open({ data: null, error: { message: 'permission denied for table project_members', code: '42501' } })
  await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(true))
  expect(await savedAccess()).toBeUndefined()
})
