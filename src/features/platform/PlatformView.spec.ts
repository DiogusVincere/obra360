import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import PlatformView from './PlatformView.vue'

const api = vi.hoisted(() => ({
  platformOverview: vi.fn(), platformOrganizations: vi.fn(), listAnnouncements: vi.fn(), createAnnouncement: vi.fn(),
  publishLegalDocument: vi.fn(), setSuspension: vi.fn(), archiveAnnouncement: vi.fn(), isActive: () => true,
}))
vi.mock('./api', () => api)
vi.mock('@/features/organizations/api', () => ({ latestLegalDocuments: async () => [] }))
vi.mock('./MfaGate.vue', () => ({
  default: { emits: ['verified'], mounted(this: { $emit: (e: string) => void }) { this.$emit('verified') }, render: () => null },
}))

const org = { id: 'o1', name: 'Construtora DEMONSTRATIVA', suspended_at: null, suspended_reason: null,
  admins: 1, engineers: 0, collaborators: 0, clients: 0, projects: 0, created_at: '2026-12-01T00:00:00Z' }

beforeEach(() => {
  vi.clearAllMocks()
  api.platformOverview.mockResolvedValue({ organizations: 1, suspended: 0, active_people: 1, by_month: [] })
  api.platformOrganizations.mockResolvedValue([org])
  api.listAnnouncements.mockResolvedValue([])
})

it('avisos, termos e suspensão ficam inertes enquanto o envio está em curso', async () => {
  const view = mount(PlatformView, { global: { stubs: { PageStamp: true } } })
  await flushPromises()
  let finish: (value?: unknown) => void = () => {}
  api.createAnnouncement.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  await view.get('#ann-title').setValue('Manutenção DEMONSTRATIVA')
  await view.get('#ann-body').setValue('Texto do aviso DEMONSTRATIVO')
  const forms = view.findAll('form')
  await forms[0]!.trigger('submit')
  expect(forms.every((form) => form.attributes('inert') !== undefined)).toBe(true)
  finish()
  await flushPromises()
  expect(forms.some((form) => form.attributes('inert') !== undefined)).toBe(false)
  expect((view.get('#ann-title').element as HTMLInputElement).value).toBe('')
})

it('o quadro da tabela de empresas é uma região com nome próprio e entra na ordem do Tab', async () => {
  const view = mount(PlatformView, { global: { stubs: { PageStamp: true } } })
  await flushPromises()
  const frame = view.get('.table-wrap')
  expect(frame.attributes('role')).toBe('region')
  expect(frame.attributes('aria-label')).toBe('Tabela de empresas, role para o lado')
  expect(frame.attributes('tabindex')).toBe('0')
})
