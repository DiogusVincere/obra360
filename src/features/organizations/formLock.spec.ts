import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import CreateOrganizationView from './CreateOrganizationView.vue'
import ProfileView from './ProfileView.vue'

const api = vi.hoisted(() => ({
  getMyProfile: vi.fn(async () => ({ full_name: 'Pessoa DEMONSTRATIVA', professional_council: null, council_number: null, council_uf: null })),
  updateMyProfile: vi.fn(), createOrganization: vi.fn(),
}))
vi.mock('./api', () => api)
vi.mock('vue-router', () => ({ useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('./LegalAcceptance.vue', () => ({
  default: { emits: ['change'], mounted(this: { $emit: (e: string, ids: string[]) => void }) { this.$emit('change', ['termo']) }, render: () => null },
}))

it.each([
  ['perfil', ProfileView, api.updateMyProfile],
  ['criar empresa', CreateOrganizationView, api.createOrganization],
])('%s: o formulário trava enquanto grava, e o que entra como salvo é o que foi enviado', async (_, screen, request) => {
  const view = mount(screen, { global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const form = () => view.get('form')
  await form().get('input').setValue('Nome DEMONSTRATIVO')
  expect(hasUnsavedEdits()).toBe(true)
  let finish: (value: unknown) => void = () => {}
  request.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  await form().trigger('submit')
  expect(form().attributes('inert')).toBeDefined()
  finish('org')
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(false)
  expect(form().attributes('inert')).toBeUndefined()
  view.unmount()
})
