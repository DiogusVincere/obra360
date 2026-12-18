import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import AnnouncementsBar from './AnnouncementsBar.vue'
import { myMemberships } from '@/features/organizations/api'
import { listAnnouncements } from '@/features/platform/api'

const store = vi.hoisted(() => ({ session: null as unknown as { user: { id: string } | null } }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => store.session }))
vi.mock('@/features/organizations/api', () => ({ myMemberships: vi.fn() }))
vi.mock('@/features/platform/api', () => ({ isActive: () => true, listAnnouncements: vi.fn() }))

type Memberships = Awaited<ReturnType<typeof myMemberships>>
const member = (role: string) => ({ id: role, role, status: 'active', organization_id: 'org', organizations: { name: 'DEMONSTRATIVO' } }) as Memberships[number]
const title = 'Manutenção DEMONSTRATIVO'

beforeEach(() => {
  vi.resetAllMocks()
  store.session = reactive({ user: { id: 'a' } })
  vi.mocked(listAnnouncements).mockResolvedValue(
    [{ id: 'aviso', title, body: 'Texto', level: 'info' }] as Awaited<ReturnType<typeof listAnnouncements>>)
})

it.each([
  ['só cliente', ['client'], false],
  ['sem vínculo', [], false],
  ['equipe', ['collaborator'], true],
  ['cliente numa empresa e equipe em outra', ['client', 'engineer'], true],
])('%s: aviso visível = %s', async (_name, roles, visible) => {
  vi.mocked(myMemberships).mockResolvedValue(roles.map(member))
  const bar = mount(AnnouncementsBar)
  await flushPromises()
  expect(bar.text().includes(title)).toBe(visible)
  expect(vi.mocked(listAnnouncements).mock.calls).toHaveLength(visible ? 1 : 0)
})

it('trocar da equipe para o cliente tira o aviso, mesmo com a consulta anterior ainda em andamento', async () => {
  let answer: (list: Memberships) => void = () => {}
  vi.mocked(myMemberships)
    .mockImplementationOnce(() => new Promise<Memberships>((resolve) => { answer = resolve }))
    .mockResolvedValueOnce([member('client')])
  const bar = mount(AnnouncementsBar)
  store.session.user = { id: 'b' }
  await flushPromises()
  answer([member('admin')])
  await flushPromises()
  expect(bar.text()).not.toContain(title)
})
