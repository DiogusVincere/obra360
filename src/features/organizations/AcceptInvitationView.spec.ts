import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import AcceptInvitationView from './AcceptInvitationView.vue'

const replace = vi.hoisted(() => vi.fn())
vi.mock('./api', () => ({
  getInvitation: async () => ({ status: 'valid', organization_name: 'Construtora DEMONSTRATIVO', role: 'engineer', email_hint: 'p***@example.com' }),
  getMyProfile: async () => ({ full_name: 'Pessoa DEMONSTRATIVA' }),
  acceptInvitation: async () => 'org',
}))
vi.mock('vue-router', () => ({ useRouter: () => ({ replace }) }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('./LegalAcceptance.vue', () => ({
  default: { emits: ['change'], mounted(this: { $emit: (e: string, ids: string[]) => void }) { this.$emit('change', ['termo']) }, render: () => null },
}))

it('nome do perfil não conta como edição; nome digitado conta até o convite ser aceito', async () => {
  const view = mount(AcceptInvitationView, { props: { token: 'DEMONSTRATIVO' } })
  await flushPromises()
  expect(view.get('input').element.value).toBe('Pessoa DEMONSTRATIVA')
  expect(hasUnsavedEdits()).toBe(false)
  await view.get('input').setValue('Outro Nome DEMONSTRATIVO')
  expect(hasUnsavedEdits()).toBe(true)
  // Já salvo quando a tela troca: a guarda de saída não pergunta.
  replace.mockImplementationOnce(() => { expect(hasUnsavedEdits()).toBe(false) })
  await view.get('button').trigger('click')
  await flushPromises()
  expect(replace).toHaveBeenCalledWith('/org/org')
  expect(view.get('.error').text()).toBe('')
  view.unmount()
})
