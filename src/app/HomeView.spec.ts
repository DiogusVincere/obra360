import 'fake-indexeddb/auto'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import HomeView from './HomeView.vue'
import { db } from '@/features/offline/db'
import { enterReadOnly, leaveReadOnly } from '@/features/offline/readOnlyMode'
import SavedProjects from '@/features/offline/SavedProjects.vue'
import { CACHE_READ_TIMEOUT_MS, OFFLINE_DB_NAME } from '@/features/offline/rawDb'
import { myMemberships, readableProjects } from '@/features/organizations/api'

const replace = vi.hoisted(() => vi.fn())
const auth = vi.hoisted(() => ({ user: { id: 'user' } as { id: string } | null }))
vi.mock('vue-router', () => ({ useRouter: () => ({ replace }) }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ get user() { return auth.user } }) }))
vi.mock('@/features/organizations/api', () => ({ myMemberships: vi.fn(), readableProjects: vi.fn(async (ids: string[]) => ids) }))
vi.mock('@/features/offline/lazy', () => ({ startOfflineQueue: vi.fn(async () => undefined), noteCacheLoaded: vi.fn(), noteSyncLoaded: vi.fn() }))

type Memberships = Awaited<ReturnType<typeof myMemberships>>
const engineer = [{ id: 'm', role: 'engineer', status: 'active', organization_id: 'org', organizations: { name: 'DEMONSTRATIVO' } }] as Memberships
const offline = new TypeError('Failed to fetch')
const open = () => mount(HomeView, { global: { stubs: { RouterLink: RouterLinkStub } } })
type View = ReturnType<typeof open>
const links = (view: View) => view.findAllComponents(RouterLinkStub).map((l) => l.props('to'))
const savedLinks = ['/org/org/obras/p1/rdo']
/** Resposta que só chega quando o teste mandar. */
function hang() {
  let answer!: (rows: Memberships) => void
  vi.mocked(myMemberships).mockReturnValueOnce(new Promise((resolve) => { answer = resolve }))
  return (rows: Memberships) => answer(rows)
}

beforeEach(async () => {
  vi.resetAllMocks()
  auth.user = { id: 'user' }
  vi.mocked(readableProjects).mockImplementation(async (ids) => ids)
  await db.delete()
})
afterEach(() => { vi.useRealTimers(); leaveReadOnly() })

async function saveProject() {
  await db.open()
  await db.cache.put({ key: 'user:rdo:org:p1', user_id: 'user', value: [{ name: 'Obra DEMONSTRATIVA' }, { staff: true }, [], null], saved_at: new Date().toISOString() })
}

it('sem rede, mostra o erro e deixa tentar de novo, sem sugerir criar empresa', async () => {
  vi.mocked(myMemberships).mockRejectedValueOnce(offline).mockResolvedValueOnce(engineer)
  const view = open()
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
  const view = open()
  await flushPromises()
  expect(view.text()).toContain('Criar empresa')
})

it('sem rede, leva direto ao que está guardado, junto do erro e do "Tentar novamente" (B1)', async () => {
  await saveProject()
  vi.mocked(myMemberships).mockRejectedValue(offline)
  const view = open()
  await vi.waitFor(() => expect(view.text()).toContain('Obra DEMONSTRATIVA'))
  expect(links(view)).toEqual(savedLinks)
  expect(view.text()).toContain('Pode estar desatualizado')
  expect(view.get('button').text()).toBe('Tentar novamente')
})

it('sem rede e sem cópias, explica e não cria o banco local (B7, B8)', async () => {
  vi.mocked(myMemberships).mockRejectedValue(offline)
  const view = open()
  await vi.waitFor(() => expect(view.text()).toContain('Nenhuma obra guardada neste aparelho.'))
  expect(view.text()).not.toContain('Criar empresa')
  expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(OFFLINE_DB_NAME)
})

it('recusa do servidor (401 ou 403) não mostra as obras guardadas (B5)', async () => {
  await saveProject()
  for (const refusal of [{ code: 'PGRST301', message: 'JWT expired' }, { code: '42501', message: 'permission denied' }]) {
    vi.mocked(myMemberships).mockRejectedValue(refusal)
    const view = open()
    await flushPromises()
    expect(view.find('[role="alert"]').exists()).toBe(true)
    expect(view.findComponent(SavedProjects).exists()).toBe(false)
    view.unmount()
  }
})

it('servidor que demora: a lista aparece em 2,5 s e dá lugar à tela normal quando ele responde (B3)', async () => {
  await saveProject()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const answer = hang()
  const view = open()
  await vi.advanceTimersByTimeAsync(CACHE_READ_TIMEOUT_MS - 1)
  expect(view.findComponent(SavedProjects).exists()).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect(view.findComponent(SavedProjects).exists()).toBe(true)
  vi.useRealTimers()
  await vi.waitFor(() => expect(links(view)).toEqual(savedLinks))
  expect(replace).not.toHaveBeenCalled()

  answer([...engineer, ...engineer.map((m) => ({ ...m, id: 'm2', organization_id: 'org2' }))])
  await flushPromises()
  expect(view.text()).toContain('Suas empresas')
  expect(view.text()).not.toContain('guardad')
})

it('demora sem cópias: continua carregando, sem dizer que não há obra guardada', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  hang()
  const view = open()
  await vi.advanceTimersByTimeAsync(CACHE_READ_TIMEOUT_MS)
  vi.useRealTimers()
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(view.text()).toContain('Carregando suas empresas')
  expect(view.text()).not.toContain('guardada')
  expect(view.get('button').text()).toBe('Tentar novamente')
})

it('resposta que chega depois de a pessoa sair da tela não navega', async () => {
  const answer = hang()
  const view = open()
  view.unmount()
  answer(engineer)
  await flushPromises()
  expect(replace).not.toHaveBeenCalled()
})

it('"Tentar novamente": a resposta da tentativa anterior não vale mais', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const first = hang()
  hang()
  const view = open()
  await vi.advanceTimersByTimeAsync(CACHE_READ_TIMEOUT_MS)
  await view.get('button').trigger('click')
  first([])
  await flushPromises()
  expect(view.text()).toContain('Carregando suas empresas')
  expect(view.text()).not.toContain('Criar empresa')
})

it('com a lista de empresas respondida, tira as cópias da obra perdida, mesmo de quem virou cliente (B4)', async () => {
  await saveProject()
  await db.cache.put({ key: 'user:rdo:org:p2', user_id: 'user', value: {}, saved_at: new Date(Date.now() - 1000).toISOString() })
  vi.mocked(myMemberships).mockResolvedValue(engineer.map((m) => ({ ...m, role: 'client' as const })))
  vi.mocked(readableProjects).mockResolvedValue(['p1'])
  open()
  await vi.waitFor(async () => expect(await db.cache.toCollection().primaryKeys()).toEqual(['user:rdo:org:p1']))
  expect(replace).toHaveBeenCalledWith('/portal/obras')
})

it('sem uid, sem banco local ou sem resposta das empresas, nem pergunta pelas obras (B4a)', async () => {
  vi.mocked(myMemberships).mockResolvedValue(engineer)
  open()
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(OFFLINE_DB_NAME)
  await saveProject()
  auth.user = null
  open()
  auth.user = { id: 'user' }
  vi.mocked(myMemberships).mockRejectedValue(offline)
  open()
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(readableProjects).not.toHaveBeenCalled()
  expect(await db.cache.count()).toBe(1)
})

it('a conta muda antes da resposta: não apaga (B4a)', async () => {
  await saveProject()
  vi.mocked(myMemberships).mockResolvedValue(engineer)
  vi.mocked(readableProjects).mockImplementation(async () => { auth.user = { id: 'outra' }; return [] })
  open()
  await vi.waitFor(() => expect(readableProjects).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(await db.cache.count()).toBe(1)
})

it('login vencido e sem rede: mostra logo as cópias do dono da sessão guardada, sem consultar o servidor', async () => {
  await saveProject()
  enterReadOnly({ uid: 'user', email: null, expiresAtMs: Date.now(), iatMs: null })
  const view = open()
  await vi.waitFor(() => expect(links(view)).toEqual(savedLinks))
  expect(view.get('[role="alert"]').text()).toContain('Somente leitura')
  expect(myMemberships).not.toHaveBeenCalled()
})

it('convite descartado por e-mail diferente: explica, sem revelar e-mail, e manda abrir o link do convite', async () => {
  sessionStorage.setItem('obra360.inviteOtherEmail', '1')
  vi.mocked(myMemberships).mockResolvedValueOnce([] as Memberships)
  const view = open()
  await flushPromises()
  expect(view.get('[role="status"]').text()).toContain('enviado para outro e-mail')
  expect(view.text()).toContain('Não crie uma empresa')
  expect(sessionStorage.getItem('obra360.inviteOtherEmail')).toBeNull()
  view.unmount()
})
