import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { openLinkHint } from '@/shared/lib/unsavedEdits'
import MembersView from './MembersView.vue'

const create = vi.hoisted(() => vi.fn())
const invitationsList = vi.hoisted(() => vi.fn())
const revoke = vi.hoisted(() => vi.fn())
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'admin' } }) }))
vi.mock('./api', () => ({
  getOrganization: async () => ({ name: 'Construtora DEMONSTRATIVO' }),
  listInvitations: invitationsList, revokeInvitation: revoke, listMembers: async () => [], validationWarning: () => null,
  myPermissions: async () => ({ memberId: 'm', canManageUsers: true }),
  createInvitation: create,
}))

const invitation = { invitation_id: 'i', link: 'https://exemplo.test/convite#DEMONSTRATIVO', expires_at: '2026-12-20T12:00:00Z' }
beforeEach(() => {
  create.mockReset()
  create.mockResolvedValue(invitation)
  invitationsList.mockReset()
  invitationsList.mockResolvedValue([])
  revoke.mockReset()
  revoke.mockResolvedValue(undefined)
})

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

const row = { id: 'i', email: 'pessoa@example.com', role: 'collaborator', expires_at: '2099-01-01T00:00:00Z', used_at: null, revoked_at: null }

it('cancelar o convite recém-gerado tira o link do bloco "Link criado"', async () => {
  invitationsList.mockResolvedValue([row])
  const view = mount(MembersView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true, PageStamp: true } } })
  await flushPromises()
  await view.get('#inv-email').setValue('pessoa@example.com')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.text()).toContain('Link criado')
  invitationsList.mockResolvedValue([{ ...row, revoked_at: '2026-12-20T12:00:00Z' }])
  await view.findAll('button').find((b) => b.text() === 'Cancelar convite')!.trigger('click')
  await flushPromises()
  expect(revoke).toHaveBeenCalledWith('i')
  expect(view.text()).not.toContain('Link criado')
  expect(view.find('input[aria-label="Link do convite"]').exists()).toBe(false)
  view.unmount()
})

it('falha ao carregar os convites avisa, em vez de mostrar a lista vazia, e tem "Tentar de novo"', async () => {
  invitationsList.mockRejectedValueOnce(new Error('sem rede'))
  const view = mount(MembersView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true, PageStamp: true } } })
  await flushPromises()
  expect(view.get('div[role="alert"]').text()).toContain('Não foi possível carregar os convites')
  invitationsList.mockResolvedValue([row])
  await view.findAll('button').find((b) => b.text() === 'Tentar de novo')!.trigger('click')
  await flushPromises()
  expect(view.text()).not.toContain('Não foi possível carregar os convites')
  expect(view.text()).toContain('pessoa@example.com')
  view.unmount()
})

it('o cancelamento já gravou: o link some mesmo que a lista falhe ao recarregar', async () => {
  invitationsList.mockResolvedValue([row])
  const view = mount(MembersView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true, PageStamp: true } } })
  await flushPromises()
  await view.get('#inv-email').setValue('pessoa@example.com')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.text()).toContain('Link criado')
  invitationsList.mockRejectedValue(new Error('sem rede'))
  await view.findAll('button').find((b) => b.text() === 'Cancelar convite')!.trigger('click')
  await flushPromises()
  expect(revoke).toHaveBeenCalledWith('i')
  expect(view.text()).not.toContain('Link criado')
  view.unmount()
})

const montar = () => mount(MembersView, { props: { orgId: 'org' }, attachTo: document.body, global: { stubs: { RouterLink: true, PageStamp: true } } })

it('depois de gerar o convite, o foco vai para o aviso "Link criado"', async () => {
  const view = montar()
  await flushPromises()
  await view.get('#inv-email').setValue('pessoa@example.com')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(document.activeElement?.textContent).toContain('Link criado')
  view.unmount()
})

it('falha ao gerar o convite: o erro recebe o foco e fica ligado ao campo de e-mail', async () => {
  create.mockRejectedValueOnce(new Error('E-mail inválido'))
  const view = montar()
  await flushPromises()
  await view.get('#inv-email').setValue('pessoa')
  await view.get('form').trigger('submit')
  await flushPromises()
  const campo = view.get('#inv-email')
  expect(campo.attributes('aria-invalid')).toBe('true')
  expect(campo.attributes('aria-describedby')).toBe('members-error')
  expect(document.activeElement).toBe(view.get('#members-error').element)
  expect(view.get('#members-error').text()).toContain('E-mail inválido')
  view.unmount()
})

it('cancelar: o botão tem o nome da pessoa, o resultado é avisado e o foco vai para a lista', async () => {
  invitationsList.mockResolvedValue([row])
  const view = montar()
  await flushPromises()
  const botao = view.get('button[aria-label^="Cancelar convite de pessoa@example.com"]')
  expect(botao.text()).toBe('Cancelar convite')
  invitationsList.mockResolvedValue([{ ...row, revoked_at: '2026-12-20T12:00:00Z' }])
  await botao.trigger('click')
  await flushPromises()
  expect(view.get('div[role="status"], p[role="status"]').text()).toContain('Convite de pessoa@example.com cancelado.')
  expect(document.activeElement?.textContent).toContain('Convites gerados')
  view.unmount()
})

it('cancelar com falha leva o foco ao erro', async () => {
  invitationsList.mockResolvedValue([row])
  revoke.mockRejectedValueOnce(new Error('sem rede'))
  const view = montar()
  await flushPromises()
  await view.get('button[aria-label^="Cancelar convite de"]').trigger('click')
  await flushPromises()
  expect(document.activeElement).toBe(view.get('#members-error').element)
  view.unmount()
})

it('falha de rede ao gerar não marca o e-mail como inválido; só o alerta', async () => {
  create.mockRejectedValueOnce(new Error('Failed to fetch'))
  const view = montar()
  await flushPromises()
  await view.get('#inv-email').setValue('pessoa@example.com')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.get('#inv-email').attributes('aria-invalid')).toBeUndefined()
  expect(view.get('#inv-email').attributes('aria-describedby')).toBeUndefined()
  expect(view.get('#members-error').text()).toContain('Sem conexão')
  view.unmount()
})

it('o foco não é roubado: quem foi para outro campo durante o envio fica onde está', async () => {
  const view = montar()
  await flushPromises()
  const outro = document.createElement('input')
  document.body.appendChild(outro)
  await view.get('#inv-email').setValue('pessoa@example.com')
  let finish: (value: unknown) => void = () => {}
  create.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  await view.get('form').trigger('submit')
  outro.focus()
  finish(invitation)
  await flushPromises()
  expect(document.activeElement).toBe(outro)
  outro.remove()
  view.unmount()
})

it('cancelar grava e a linha já sai de "Válido até", mesmo que a recarga falhe', async () => {
  invitationsList.mockResolvedValue([row])
  const view = montar()
  await flushPromises()
  invitationsList.mockRejectedValue(new Error('sem rede'))
  await view.get('button[aria-label^="Cancelar convite de"]').trigger('click')
  await flushPromises()
  expect(revoke).toHaveBeenCalledWith('i')
  expect(view.find('button[aria-label^="Cancelar convite de"]').exists()).toBe(false)
  expect(view.text()).not.toContain('Válido até')
  view.unmount()
})
