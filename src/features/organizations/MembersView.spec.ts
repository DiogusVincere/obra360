import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { openLinkHint } from '@/shared/lib/unsavedEdits'
import MembersView from './MembersView.vue'

vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'admin' } }) }))
vi.mock('./api', () => ({
  getOrganization: async () => ({ name: 'Construtora DEMONSTRATIVO' }),
  listInvitations: async () => [], listMembers: async () => [], validationWarning: () => null,
  myPermissions: async () => ({ memberId: 'm', canManageUsers: true }),
  createInvitation: async () => ({ invitation_id: 'i', link: 'https://exemplo.test/convite#DEMONSTRATIVO', expires_at: '2026-12-20T12:00:00Z' }),
}))

it('link de convite recém-gerado não some numa atualização sem aviso', async () => {
  const view = mount(MembersView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true, PageStamp: true } } })
  await flushPromises()
  expect(openLinkHint()).toBe('')
  await view.get('#inv-email').setValue('pessoa@example.com')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(openLinkHint()).toContain('Copie antes o link')
  view.unmount()
  expect(openLinkHint()).toBe('')
})
