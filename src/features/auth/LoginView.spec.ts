import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import LoginView from './LoginView.vue'

vi.mock('vue-router', () => ({ useRoute: () => ({ query: {}, path: '/entrar' }), useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('./session', () => ({ useSessionStore: () => ({ sendMagicLink: async () => undefined }) }))

it('e-mail digitado conta como edição até o link ser enviado', async () => {
  const view = mount(LoginView)
  expect(hasUnsavedEdits()).toBe(false)
  await view.get('input').setValue('pessoa@example.com')
  expect(hasUnsavedEdits()).toBe(true)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(false)
  view.unmount()
})
