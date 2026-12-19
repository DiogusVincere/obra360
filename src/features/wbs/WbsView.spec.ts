import 'fake-indexeddb/auto'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '@/features/offline/db'
import { enterReadOnly, leaveReadOnly } from '@/features/offline/readOnlyMode'
import { syncState } from '@/features/offline/sync'
import { listSnapshots } from './api'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import WbsView from './WbsView.vue'

const START = vi.hoisted(() => ({ name: 'Alvenaria DEMONSTRATIVO', weight: 1, percent: 10 }))
const answers = vi.hoisted(() => ({ link: null as unknown, wait: null as Promise<void> | null, edit: false, ...START }))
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
vi.mock('@/features/offline/sync', async (original) => ({
  ...await original<typeof import('@/features/offline/sync')>(), submit: async () => 'sent',
}))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: answers.edit, manageUsers: false }) }))
vi.mock('./api', async (original) => ({
  ...await original<typeof import('./api')>(),
  listWbs: async () => {
    await answers.wait
    return [{ id: 'servico', parent_id: null, kind: 'service', name: answers.name, position: 1,
      weight: answers.weight, percent: answers.percent, measurement_method: 'percent', op_status: 'in_progress', active: true, quality_status: 'not_applicable' }]
  },
  getProgress: async () => ({ project: { physical: null, validated: null, weightsDefaulted: false }, byNode: new Map() }),
  listSnapshots: vi.fn(async () => []),
  listTemplates: async () => [{ id: 'modelo', name: 'Modelo DEMONSTRATIVO', description: null, is_demo: false }],
  updateNode: async () => undefined,
  setWeight: async () => undefined,
}))

const ALLOWED = { data: { can_update_services: true, can_publish: false }, error: null }
let view: VueWrapper

beforeEach(async () => {
  answers.wait = null
  answers.edit = false
  Object.assign(answers, START)
  await db.cache.clear()
})
afterEach(() => { view?.unmount(); leaveReadOnly() })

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

/** Muda um campo do item e salva com a releitura presa em `wait`; devolve o campo. */
async function change(label: string, value: string, wait: () => Promise<void>) {
  answers.edit = true
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  await view.get('#wbs-item-servico').trigger('click')
  const field = (text = label) => view.findAll('label').filter((l) => l.text().startsWith(text)).map((l) => l.find('input')).find((i) => i.exists())!
  await field().setValue(value)
  if (label === 'Peso') await field('Motivo da mudança').setValue('motivo')
  answers.wait = wait()
  await view.findAll('form').find((f) => f.element.contains(field().element))!.trigger('submit')
  return field
}

it.each([
  { label: 'Nome', value: 'Alvenaria renomeada', done: 'Nome atualizado.' },
  { label: 'Peso', value: '7', done: 'Peso atualizado.' },
  { label: 'Percentual executado', value: '60', done: 'Progresso salvo.' },
])('salvar $label com a releitura lenta ou sem rede: o campo não volta ao valor antigo da cópia', async ({ label, value, done }) => {
  let arrive!: () => void
  let field = await change(label, value, () => new Promise((resolve) => { arrive = resolve }))
  await new Promise((resolve) => setTimeout(resolve, 2_800))
  expect(field().element.value).toBe(value)
  expect(view.text()).not.toContain(done)
  Object.assign(answers, { name: 'Alvenaria renomeada', weight: 7, percent: 60 })
  arrive()
  await vi.waitFor(() => expect(view.text()).toContain(done))
  expect(field().element.value).toBe(value)

  Object.assign(answers, START)
  await db.cache.clear()
  answers.wait = null
  field = await change(label, value, () => Promise.reject(new TypeError('Failed to fetch')))
  await vi.waitFor(() => expect(view.text()).toContain(done))
  expect(field().element.value).toBe(value)
}, 15_000)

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

it('somente leitura: nenhum campo da EAP aceita digitação, e abrir e fechar o item continuam', async () => {
  answers.edit = true
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  view.unmount()
  enterReadOnly({ uid: 'user', email: null, expiresAtMs: Date.now() - 1, iatMs: null })
  view = mount(WbsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  const button = (label: string) => view.findAll('button').find((item) => item.text().includes(label))
  await vi.waitFor(() => expect(button(START.name)).toBeTruthy())
  await button(START.name)!.trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('Modelo DEMONSTRATIVO'))

  // O jsdom não repassa o bloqueio do fieldset aos campos: confere o próprio campo e os fieldsets em volta.
  const locked = (el: Element) => el.hasAttribute('disabled') || !!el.closest('fieldset[disabled]')
  const fields = view.findAll('input, select, textarea').filter((item) => item.attributes('hidden') === undefined)
  // Progresso, justificativa, item, peso, inspeção, foto, modelo e item novo.
  expect(fields.length).toBeGreaterThan(15)
  expect(fields.filter((item) => !locked(item.element)).map((item) => item.element.parentElement?.textContent?.trim())).toEqual([])
  expect(locked(button('Tentar de novo')!.element)).toBe(true)
  // Item aberto com os campos travados: sair da tela ou recarregar não pergunta.
  expect(hasUnsavedEdits()).toBe(false)

  expect(locked(button('Fechar item')!.element)).toBe(false)
  await button('Fechar item')!.trigger('click')
  expect(button('Fechar item')).toBeUndefined()
  expect(locked(button(START.name)!.element)).toBe(false)
})
