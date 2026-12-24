import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { openLinkHint } from '@/shared/lib/unsavedEdits'
import MembersView from './MembersView.vue'

const create = vi.hoisted(() => vi.fn())
const invitationsList = vi.hoisted(() => vi.fn())
const revoke = vi.hoisted(() => vi.fn())
const members = vi.hoisted(() => vi.fn())
const perms = vi.hoisted(() => vi.fn())
const setValidate = vi.hoisted(() => vi.fn())
const warning = vi.hoisted(() => vi.fn<(...args: unknown[]) => string | null>(() => null))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'admin' } }) }))
vi.mock('./api', () => ({
  getOrganization: async () => ({ name: 'Construtora DEMONSTRATIVO' }),
  listInvitations: invitationsList, revokeInvitation: revoke, listMembers: members, validationWarning: warning, setCanValidate: setValidate,
  myPermissions: perms,
  createInvitation: create,
}))

// A api de verdade (e, com ela, o supabase-js) é importada aqui, no carregamento do arquivo, e não dentro do teste: a primeira importação
// é a parte lenta e, dentro do teste, contava contra o limite de 5 s numa máquina carregada.
const { validationWarning } = await vi.importActual<typeof import('./api')>('./api')
const invitation = { invitation_id: 'i', link: 'https://exemplo.test/convite#DEMONSTRATIVO', expires_at: '2026-12-20T12:00:00Z' }
beforeEach(() => {
  create.mockReset()
  create.mockResolvedValue(invitation)
  members.mockReset()
  members.mockResolvedValue([])
  perms.mockReset()
  perms.mockResolvedValue({ memberId: 'm', role: 'admin', canManageUsers: true })
  setValidate.mockReset()
  setValidate.mockResolvedValue(undefined)
  invitationsList.mockReset()
  invitationsList.mockResolvedValue([])
  revoke.mockReset()
  revoke.mockResolvedValue(undefined)
})

it('US-03: dar "pode validar" a quem não tem registro profissional grava e só então mostra o aviso, sem bloquear', async () => {
  warning.mockImplementation(validationWarning as (...args: unknown[]) => string | null)
  const people = (validating: boolean) => [
    { id: 'e1', profile_id: 'p1', role: 'engineer', status: 'active', can_validate: validating,
      profiles: { full_name: 'Engenheira DEMONSTRATIVO', professional_council: null, council_number: null } },
    { id: 'e2', profile_id: 'p2', role: 'engineer', status: 'active', can_validate: true,
      profiles: { full_name: 'Engenheiro DEMONSTRATIVO', professional_council: 'CREA', council_number: '123456' } },
  ]
  members.mockResolvedValueOnce(people(false)).mockResolvedValue(people(true))
  const view = mount(MembersView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true, PageStamp: true } } })
  await flushPromises()
  const row = (name: string) => view.findAll('li').find((li) => li.text().includes(name))!
  expect(row('Engenheira DEMONSTRATIVO').text()).not.toMatch(/CREA\/CAU\/CFT\/CRT/)
  // Marcar a caixa não é barrado pelo aviso: a gravação acontece.
  await row('Engenheira DEMONSTRATIVO').get('[aria-label="Pode validar serviços: Engenheira DEMONSTRATIVO"]').setValue(true)
  await flushPromises()
  expect(setValidate).toHaveBeenCalledWith('e1', true)
  expect(row('Engenheira DEMONSTRATIVO').text()).toMatch(/CREA\/CAU\/CFT\/CRT/)
  expect((row('Engenheira DEMONSTRATIVO').get('[aria-label="Pode validar serviços: Engenheira DEMONSTRATIVO"]').element as HTMLInputElement).checked).toBe(true)
  expect(row('Engenheiro DEMONSTRATIVO').text()).not.toMatch(/CREA\/CAU\/CFT\/CRT/)
  warning.mockReset().mockReturnValue(null)
  view.unmount()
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

const pessoa = (id: string, role: string, can_validate: boolean, name = id) => ({ id, role, status: 'active', can_validate, profiles: { full_name: name } })

it('"pode validar" que a RLS recusa (zero linhas) é desfeito na caixa e avisado', async () => {
  members.mockResolvedValue([pessoa('m', 'admin', true), pessoa('e1', 'engineer', false, 'Eng DEMONSTRATIVO')])
  setValidate.mockRejectedValueOnce(new Error('Não foi possível alterar: você não tem mais permissão para esta pessoa. Atualize a página.'))
  const view = montar()
  await flushPromises()
  const caixa = view.get<HTMLInputElement>('input[aria-label^="Pode validar serviços: Eng"]')
  await caixa.setValue(true)
  await flushPromises()
  expect(caixa.element.checked).toBe(false)
  expect(view.get('#members-error').text()).toContain('não tem mais permissão')
  view.unmount()
})

it('quem não é administrador não vê "Administrador" nem "Pode validar" no convite, e a caixa de um administrador some', async () => {
  perms.mockResolvedValue({ memberId: 'm', role: 'engineer', canManageUsers: true })
  members.mockResolvedValue([pessoa('m', 'engineer', false), pessoa('a1', 'admin', true, 'Adm DEMONSTRATIVO'), pessoa('e1', 'engineer', true, 'Eng DEMONSTRATIVO')])
  const view = montar()
  await flushPromises()
  expect(view.findAll('#inv-role option').map((o) => o.text())).not.toContain('Administrador')
  await view.get('#inv-role').setValue('engineer')
  expect(view.find('#inv-validate').exists()).toBe(false)
  expect(view.find('input[aria-label^="Pode validar serviços: Adm"]').exists()).toBe(false)
  expect(view.text()).toContain('Valida serviços')
  expect(view.get<HTMLInputElement>('input[aria-label^="Pode validar serviços: Eng"]').element.disabled).toBe(false)
  await view.get('#inv-email').setValue('pessoa@example.com')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(create).toHaveBeenCalledWith('org', 'pessoa@example.com', 'engineer', false)
  view.unmount()
})

it('engenheiro sem permissão de validar retira, mas não concede: caixa desmarcada fica desabilitada; o administrador concede', async () => {
  perms.mockResolvedValue({ memberId: 'm', role: 'engineer', canManageUsers: true })
  members.mockResolvedValue([pessoa('m', 'engineer', false), pessoa('e1', 'engineer', false, 'Eng DEMONSTRATIVO')])
  const view = montar()
  await flushPromises()
  expect(view.get<HTMLInputElement>('input[aria-label^="Pode validar serviços: Eng"]').element.disabled).toBe(true)
  view.unmount()
  perms.mockResolvedValue({ memberId: 'm', role: 'admin', canManageUsers: true })
  members.mockResolvedValue([pessoa('m', 'admin', true), pessoa('e1', 'engineer', false, 'Eng DEMONSTRATIVO')])
  const admin = montar()
  await flushPromises()
  expect(admin.get<HTMLInputElement>('input[aria-label^="Pode validar serviços: Eng"]').element.disabled).toBe(false)
  expect(admin.findAll('#inv-role option').map((o) => o.text())).toContain('Administrador')
  admin.unmount()
})

const engineer = { id: 'e', profile_id: 'p-e', role: 'engineer', status: 'active', can_validate: false, profiles: { full_name: 'Engenheira DEMONSTRATIVO' } }

it('"pode validar": recarga que falha, resposta perdida e permissão perdida dão cada uma o aviso certo', async () => {
  members.mockResolvedValue([engineer])
  const view = mount(MembersView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true, PageStamp: true } } })
  await flushPromises()
  const box = () => view.get('[aria-label="Pode validar serviços: Engenheira DEMONSTRATIVO"]')
  // Gravou, mas a lista não volta.
  members.mockRejectedValueOnce(new Error('Failed to fetch'))
  await box().setValue(true)
  await flushPromises()
  expect(setValidate).toHaveBeenCalledWith('e', true)
  expect(view.get('[role="alert"]').text()).toContain('A mudança pode ter sido gravada, mas a lista não foi atualizada')
  // A gravação não teve resposta e a recarga deu certo: a lista já mostra o gravado, sem pedir para recarregar.
  // (a caixa ficou marcada na tela: desmarcar é a próxima mudança)
  setValidate.mockRejectedValueOnce(new Error('Failed to fetch'))
  await box().setValue(false)
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toBe('A resposta não chegou. A lista mostra o que está gravado.')
  // Resposta perdida e recarga que também falha: aí sim pede para recarregar.
  setValidate.mockRejectedValueOnce(new Error('Failed to fetch'))
  members.mockRejectedValueOnce(new Error('Failed to fetch'))
  await box().setValue(false)
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('Recarregue a página para conferir.')
  // Permissão perdida (PGRST116 com code): só a recusa, sem "pode ter sido gravada".
  setValidate.mockRejectedValueOnce(Object.assign(new Error('Não foi possível alterar: você não tem mais permissão para esta pessoa. Atualize a página.'), { code: 'PGRST116' }))
  await box().setValue(false)
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('não tem mais permissão')
  expect(view.get('[role="alert"]').text()).not.toContain('pode ter sido gravada')
  view.unmount()
})

it('convite: "Engenheiro" escolhido antes de a lista chegar recebe a marcação padrão quando ela chega', async () => {
  perms.mockResolvedValue({ memberId: 'm', role: 'engineer', canManageUsers: true })
  let arrive: (value: unknown) => void = () => {}
  members.mockReturnValueOnce(new Promise((resolve) => { arrive = resolve }))
  const view = mount(MembersView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true, PageStamp: true } } })
  await flushPromises()
  await view.get('#inv-role').setValue('engineer')
  expect(view.find('#inv-validate').exists()).toBe(false)
  arrive([{ ...engineer, id: 'm', can_validate: true }])
  await flushPromises()
  expect((view.get('#inv-validate').element as HTMLInputElement).checked).toBe(true)
  // A escolha da pessoa vale: uma nova carga não marca de novo.
  await view.get('#inv-validate').setValue(false)
  members.mockResolvedValue([{ ...engineer, id: 'm', can_validate: false }])
  await view.get('#inv-email').setValue('pessoa@example.com')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(create).toHaveBeenCalledWith('org', 'pessoa@example.com', 'engineer', false)
  view.unmount()
})
