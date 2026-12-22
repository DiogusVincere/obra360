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

it('o aviso de envio é uma região viva que já existia, e "Usar outro e-mail" devolve o foco ao campo', async () => {
  const view = mount(LoginView, { attachTo: document.body })
  const region = view.get('div[role="status"]')
  expect(region.text()).toBe('')
  await view.get('input').setValue('pessoa@example.com')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.get('div[role="status"]').element).toBe(region.element)
  expect(region.text()).toContain('Link enviado')
  await view.findAll('button').find((item) => item.text() === 'Usar outro e-mail')!.trigger('click')
  await flushPromises()
  expect(document.activeElement).toBe(view.get('#email').element)
  view.unmount()
})
