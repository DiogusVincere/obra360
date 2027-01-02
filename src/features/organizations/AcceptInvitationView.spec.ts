import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import AcceptInvitationView from './AcceptInvitationView.vue'

const replace = vi.hoisted(() => vi.fn())
const accept = vi.hoisted(() => vi.fn())
const profile = vi.hoisted(() => vi.fn())
const invitation = vi.hoisted(() => vi.fn())
vi.mock('./api', () => ({
  getInvitation: invitation,
  getMyProfile: profile,
  acceptInvitation: accept,
}))
vi.mock('vue-router', () => ({ useRouter: () => ({ replace }) }))
const sessionUser = vi.hoisted(() => ({ email: undefined as string | undefined, signOut: vi.fn() }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user', email: sessionUser.email }, signOut: sessionUser.signOut }) }))
vi.mock('./LegalAcceptance.vue', () => ({
  default: { emits: ['change'], mounted(this: { $emit: (e: string, ids: string[]) => void }) { this.$emit('change', ['termo']) }, render: () => null },
}))

beforeEach(() => {
  sessionUser.email = undefined
  sessionUser.signOut.mockReset()
  accept.mockReset()
  accept.mockResolvedValue('org')
  invitation.mockReset()
  invitation.mockResolvedValue({ status: 'valid', organization_name: 'Construtora DEMONSTRATIVO', role: 'engineer', email_hint: 'p***@example.com' })
  profile.mockReset()
  profile.mockResolvedValue({ full_name: 'Pessoa DEMONSTRATIVA' })
})

it('nome do perfil não conta como edição; nome digitado conta até o convite ser aceito', async () => {
  profile.mockResolvedValue({ full_name: '' })
  const view = mount(AcceptInvitationView, { props: { token: 'DEMONSTRATIVO' } })
  await flushPromises()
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

it('nome e aceite dos termos ficam inertes enquanto o convite é aceito', async () => {
  const view = mount(AcceptInvitationView, { props: { token: 'DEMONSTRATIVO' } })
  await flushPromises()
  const area = () => view.get('#accept-full-name').element.closest('div')!
  expect(area().hasAttribute('inert')).toBe(false)
  let finish: (value: string) => void = () => {}
  accept.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  await view.get('button').trigger('click')
  expect(area().hasAttribute('inert')).toBe(true)
  finish('org')
  await flushPromises()
  expect(replace).toHaveBeenCalled()
  view.unmount()
})

it('nome que já está no perfil não se corrige aqui: o campo fica travado e o aceite leva o nome do perfil', async () => {
  const view = mount(AcceptInvitationView, { props: { token: 'DEMONSTRATIVO' } })
  await flushPromises()
  const field = view.get('#accept-full-name')
  expect((field.element as HTMLInputElement).value).toBe('Pessoa DEMONSTRATIVA')
  expect((field.element as HTMLInputElement).readOnly).toBe(true)
  expect(view.text()).toContain('não muda ao aceitar o convite')
  await view.get('button').trigger('click')
  await flushPromises()
  expect(accept).toHaveBeenCalledWith('DEMONSTRATIVO', ['termo'], 'Pessoa DEMONSTRATIVA')
  view.unmount()
})

it('"Abrindo convite…" e o aviso de convite que não abre entram em regiões vivas que já existiam vazias', async () => {
  invitation.mockResolvedValue({ status: 'used', organization_name: 'Construtora DEMONSTRATIVO', role: 'engineer', email_hint: 'p***@example.com' })
  const view = mount(AcceptInvitationView, { props: { token: 'DEMONSTRATIVO' }, attachTo: document.body })
  const status = view.get('div[role="status"]')
  const alert = view.get('div[role="alert"]')
  expect(status.text()).toContain('Abrindo convite')
  expect(alert.text()).toBe('')
  await flushPromises()
  expect(view.get('div[role="status"]').element).toBe(status.element)
  expect(status.text()).toBe('')
  expect(alert.text()).toContain('já foi utilizado')
  expect(document.activeElement).toBe(alert.get('p').element)
  view.unmount()
})

it('falha ao abrir o convite mostra o erro e "Tentar de novo"; "não encontrado" só para a resposta vazia', async () => {
  invitation.mockRejectedValueOnce(new Error('sem rede'))
  const view = mount(AcceptInvitationView, { props: { token: 'DEMONSTRATIVO' }, attachTo: document.body })
  await flushPromises()
  expect(view.text()).toContain('Não foi possível abrir o convite')
  expect(view.text()).not.toContain('Convite não encontrado')
  await view.findAll('button').find((b) => b.text() === 'Tentar de novo')!.trigger('click')
  await flushPromises()
  expect(view.text()).not.toContain('Não foi possível abrir o convite')
  expect(view.find('#accept-full-name').exists()).toBe(true)
  // O botão sumiu: o foco vai para o título do convite, não para o início da página.
  expect(document.activeElement).toBe(view.get('h1').element)
  view.unmount()

  invitation.mockResolvedValueOnce(null)
  const empty = mount(AcceptInvitationView, { props: { token: 'DEMONSTRATIVO' } })
  await flushPromises()
  expect(empty.text()).toContain('Convite não encontrado')
  expect(empty.text()).not.toContain('Não foi possível abrir o convite')
  empty.unmount()
})

it('nome travado vindo do perfil não passa pela validação: um nome antigo e curto não trava o aceite', async () => {
  profile.mockResolvedValue({ full_name: '12' })
  const view = mount(AcceptInvitationView, { props: { token: 'DEMONSTRATIVO' } })
  await flushPromises()
  await view.get('button').trigger('click')
  await flushPromises()
  expect(accept).toHaveBeenCalledWith('DEMONSTRATIVO', ['termo'], '12')
  view.unmount()
})

it.each([
  ['expired', 'Este convite expirou. Peça um novo a quem convidou você.'],
  ['revoked', 'Este convite foi cancelado. Peça um novo a quem convidou você.'],
])('convite %s: a tela mostra a mensagem certa, com o foco nela e sem formulário', async (status, mensagem) => {
  invitation.mockResolvedValue({ status, organization_name: 'Construtora DEMONSTRATIVO', role: 'engineer', email_hint: 'p***@example.com' })
  const view = mount(AcceptInvitationView, { props: { token: 'DEMONSTRATIVO' }, attachTo: document.body, global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } })
  await flushPromises()
  const alert = view.get('div[role="alert"]')
  expect(alert.text().replace(/\s+/g, ' ')).toBe(`${mensagem} Ir para o início`)
  expect(document.activeElement).toBe(alert.get('p').element)
  expect(view.find('#accept-full-name').exists()).toBe(false)
  view.unmount()
})

it('entrou com outro e-mail: avisa antes do formulário, sem mostrar o e-mail de quem entrou nem pedir nome e termos', async () => {
  sessionUser.email = 'outra.pessoa@gmail.com'
  const view = mount(AcceptInvitationView, { props: { token: 'DEMONSTRATIVO' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  expect(view.get('[role="alert"] .error').text()).toContain('e-mail diferente')
  expect(view.text()).not.toContain('outra.pessoa@gmail.com')
  expect(view.find('#accept-full-name').exists()).toBe(false)
  await view.findAll('button').find((b) => b.text().includes('Sair e entrar'))!.trigger('click')
  expect(sessionUser.signOut).toHaveBeenCalledWith({ keepNext: true })
  expect(sessionStorage.getItem('obra360.postLoginNext')).toContain('/convite/DEMONSTRATIVO')
  view.unmount()
})

it('e-mail que bate com a dica do convite: o formulário aparece', async () => {
  sessionUser.email = 'Pessoa@Example.com'
  const view = mount(AcceptInvitationView, { props: { token: 'DEMONSTRATIVO' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  expect(view.find('#accept-full-name').exists()).toBe(true)
  view.unmount()
})

it('convite já usado: diz o que fazer e oferece ir para o início', async () => {
  invitation.mockResolvedValue({ status: 'used', organization_name: 'Construtora DEMONSTRATIVO', role: 'engineer', email_hint: 'p***@example.com' })
  const view = mount(AcceptInvitationView, { props: { token: 'DEMONSTRATIVO' }, global: { stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } })
  await flushPromises()
  expect(view.get('.error').text()).toContain('a empresa já está na sua lista')
  expect(view.get('.error a').attributes('href')).toBe('/')
  view.unmount()
})
