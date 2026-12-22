import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { openLinkHint } from '@/shared/lib/unsavedEdits'
import MembersView from './MembersView.vue'

const create = vi.hoisted(() => vi.fn())
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'admin' } }) }))
vi.mock('./api', () => ({
  getOrganization: async () => ({ name: 'Construtora DEMONSTRATIVO' }),
  listInvitations: async () => [], listMembers: async () => [], validationWarning: () => null,
  myPermissions: async () => ({ memberId: 'm', canManageUsers: true }),
  createInvitation: create,
}))

const invitation = { invitation_id: 'i', link: 'https://exemplo.test/convite#DEMONSTRATIVO', expires_at: '2026-12-20T12:00:00Z' }
beforeEach(() => { create.mockReset(); create.mockResolvedValue(invitation) })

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

it('o formulário de convite fica inerte enquanto o link é gerado', async () => {
  const view = mount(MembersView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true, PageStamp: true } } })
  await flushPromises()
  await view.get('#inv-email').setValue('pessoa@example.com')
  const form = view.get('form')
  let finish: (value: unknown) => void = () => {}
  create.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  await form.trigger('submit')
  expect(form.attributes('inert')).toBeDefined()
  finish(invitation)
  await flushPromises()
  expect(form.attributes('inert')).toBeUndefined()
})
