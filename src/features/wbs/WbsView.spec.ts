import 'fake-indexeddb/auto'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '@/features/offline/db'
import { syncState } from '@/features/offline/sync'
import { listSnapshots, updateNode } from './api'
import WbsView from './WbsView.vue'

const answers = vi.hoisted(() => ({ link: null as unknown, name: 'Alvenaria DEMONSTRATIVO', wait: null as Promise<void> | null, edit: false }))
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
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: answers.edit, manageUsers: false }) }))
vi.mock('./api', async (original) => ({
  ...await original<typeof import('./api')>(),
  listWbs: async () => {
    await answers.wait
    return [{ id: 'servico', parent_id: null, kind: 'service', name: answers.name, position: 1,
      weight: 1, op_status: 'in_progress', active: true, quality_status: 'not_applicable' }]
  },
  getProgress: async () => ({ project: { physical: null, validated: null, weightsDefaulted: false }, byNode: new Map() }),
  listSnapshots: vi.fn(async () => []),
  updateNode: vi.fn(async () => undefined),
}))

const ALLOWED = { data: { can_update_services: true, can_publish: false }, error: null }
let view: VueWrapper

beforeEach(async () => {
  answers.wait = null
  answers.edit = false
  answers.name = 'Alvenaria DEMONSTRATIVO'
  await db.cache.clear()
})
afterEach(() => view?.unmount())

async function open(link: unknown) {
  view?.unmount()
  answers.link = link
  view = mount(WbsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true, WbsTemplates: true } } })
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

it('rede lenta: a árvore que chega depois da cópia aparece sozinha e tira o aviso de cópia', async () => {
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  let arrive!: () => void
  answers.wait = new Promise((resolve) => { arrive = resolve })
  answers.name = 'Alvenaria nova DEMONSTRATIVO'
  await open(ALLOWED)
  await vi.waitFor(() => expect(view.text()).toContain('O servidor ainda não respondeu. Mostrando a EAP'), { timeout: 5_000 })
  expect(view.text()).not.toContain('Alvenaria nova')
  arrive()
  await vi.waitFor(() => expect(view.text()).toContain('Alvenaria nova DEMONSTRATIVO'))
  expect(view.text()).not.toContain('ainda não respondeu')
}, 15_000)

it('rede lenta: EAP recusada (403) não volta à tela quando as permissões chegam depois', async () => {
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  let refuse!: (err: unknown) => void
  let grant!: (link: unknown) => void
  answers.wait = new Promise((_resolve, reject) => { refuse = reject })
  await open(new Promise((resolve) => { grant = resolve }))
  await vi.waitFor(() => expect(view.text()).toContain('O servidor ainda não respondeu. Mostrando a EAP'), { timeout: 5_000 })
  refuse(Object.assign(new Error('permission denied'), { code: '42501', status: 403 }))
  await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(true))
  grant(ALLOWED)
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(view.text()).not.toContain('Alvenaria')
}, 15_000)

/** Abre o item, renomeia e salva com a releitura presa em `wait`; devolve o campo do nome. */
async function rename(wait: () => Promise<void>) {
  answers.edit = true
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  await view.get('#wbs-item-servico').trigger('click')
  const field = () => view.findAll('input').find((i) => /^Alvenaria/.test(i.element.value))!
  await field().setValue('Alvenaria renomeada')
  answers.wait = wait()
  await view.findAll('form').find((f) => f.element.contains(field().element))!.trigger('submit')
  expect(updateNode).toHaveBeenCalled()
  return field
}

it('salvar com a releitura lenta: o campo não volta ao valor antigo da cópia e acompanha a resposta', async () => {
  let arrive!: () => void
  const field = await rename(() => new Promise((resolve) => { arrive = resolve }))
  await new Promise((resolve) => setTimeout(resolve, 2_800))
  expect(field().element.value).toBe('Alvenaria renomeada')
  expect(view.text()).not.toContain('Nome atualizado.')
  answers.name = 'Alvenaria renomeada'
  arrive()
  await vi.waitFor(() => expect(view.text()).toContain('Nome atualizado.'))
  expect(field().element.value).toBe('Alvenaria renomeada')
}, 15_000)

it('salvar e a rede cair na releitura: o campo fica com o que foi gravado, não com a cópia antiga', async () => {
  const field = await rename(() => Promise.reject(new TypeError('Failed to fetch')))
  await vi.waitFor(() => expect(view.text()).toContain('Nome atualizado.'))
  expect(field().element.value).toBe('Alvenaria renomeada')
})

it('lista de fotografias de progresso: a resposta antiga não cobre a mais nova', async () => {
  const shot = (id: string, physical: number) => ({ id, kind: 'manual', taken_at: '2026-12-01T12:00:00Z', published: false,
    physical_percent: physical, validated_percent: null })
  await open({ data: { can_update_services: true, can_publish: true }, error: null })
  await vi.waitFor(() => expect(listSnapshots).toHaveBeenCalled())
  await flushPromises()
  let old!: (list: unknown) => void
  vi.mocked(listSnapshots).mockClear()
    .mockReturnValueOnce(new Promise((resolve) => { old = resolve }) as never)
    .mockResolvedValueOnce([shot('nova', 22)] as never)
  syncState.lastSentAt++
  await vi.waitFor(() => expect(listSnapshots).toHaveBeenCalledTimes(1))
  syncState.lastSentAt++
  await vi.waitFor(() => expect(view.text()).toContain('físico 22'))
  old([shot('velha', 11)])
  await flushPromises()
  expect(view.text()).toContain('físico 22')
  expect(view.text()).not.toContain('físico 11')
})
