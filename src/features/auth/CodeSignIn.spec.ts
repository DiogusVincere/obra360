import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import { saveNext } from './next'
import { onCallbackPage } from './navigation'
import CodeSignIn from './CodeSignIn.vue'
import LoginView from './LoginView.vue'

const h = vi.hoisted(() => ({ verifyOtp: vi.fn(), replace: vi.fn(), sendMagicLink: vi.fn() }))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {}, path: '/entrar' }), useRouter: () => ({ replace: h.replace }) }))
vi.mock('./session', () => ({ useSessionStore: () => ({ sendMagicLink: h.sendMagicLink }) }))
vi.mock('@/services/supabase', () => ({ supabase: { auth: { verifyOtp: h.verifyOtp } } }))

const email = 'pessoa@example.com'
const ok = { data: { session: { user: { email } } }, error: null }

beforeEach(() => {
  vi.resetAllMocks()
  sessionStorage.clear()
  h.verifyOtp.mockResolvedValue(ok)
})

async function submit(code: string) {
  const view = mount(CodeSignIn, { props: { email: ' Pessoa@Example.com ' } })
  await view.get('input').setValue(code)
  await view.get('form').trigger('submit')
  await flushPromises()
  return view
}

it('aceita o código colado com espaços e volta para o destino guardado', async () => {
  saveNext('/convite/abc', undefined, undefined, email)
  // Durante a verificação, o usuário que aparece nesta aba é o desta tela: a sessão não pode recarregar a página.
  h.verifyOtp.mockImplementation(async () => { expect(onCallbackPage()).toBe(true); return ok })
  await submit(' 123 456 78 ')
  expect(h.verifyOtp).toHaveBeenCalledExactlyOnceWith({ email, token: '12345678', type: 'email' })
  expect(h.replace).toHaveBeenCalledExactlyOnceWith('/convite/abc')
  expect(onCallbackPage()).toBe(false)
})

it('o campo pede o preenchimento automático do código e não limita a quantidade de números', () => {
  const input = mount(CodeSignIn, { props: { email } }).get('input')
  expect(input.attributes('autocomplete')).toBe('one-time-code')
  expect(input.attributes('inputmode')).toBe('numeric')
  expect(input.attributes('maxlength')).toBeUndefined()
})

it.each([
  [{ code: 'otp_expired', status: 403, message: 'Token has expired or is invalid' }, 'Código errado ou vencido'],
  [{ code: 'over_request_rate_limit', status: 429, message: 'rate limit' }, 'Muitas tentativas'],
])('recusa do servidor vira mensagem clara e não navega', async (error, message) => {
  h.verifyOtp.mockResolvedValue({ data: { session: null }, error })
  const view = await submit('000000')
  expect(view.get('[role="alert"]').text()).toContain(message)
  expect(h.replace).not.toHaveBeenCalled()
  expect(onCallbackPage()).toBe(false)
})

it('código vencido: oferece pedir outro para o mesmo e-mail, pelo envio da tela de entrada', async () => {
  h.verifyOtp.mockResolvedValue({ data: { session: null }, error: { code: 'otp_expired', status: 403, message: 'Token has expired or is invalid' } })
  h.sendMagicLink.mockResolvedValue(undefined)
  const view = await submit('000000')
  const again = view.findAll('button').find((b) => b.text().startsWith('Pedir novo código'))!
  expect(again.text()).toContain(email)
  await again.trigger('click')
  await flushPromises()
  expect(h.sendMagicLink).toHaveBeenCalledExactlyOnceWith(' Pessoa@Example.com ')
  expect(view.get('[role="status"]').text()).toContain('Enviamos um novo código')
  expect(view.findAll('button').some((b) => b.text().startsWith('Pedir novo código'))).toBe(false)
  // Pedido cedo demais: o limite do servidor vira a mesma mensagem de espera.
  await submit('000000').then(async (second) => {
    h.sendMagicLink.mockRejectedValueOnce({ status: 429, message: 'rate limit' })
    await second.findAll('button').find((b) => b.text().startsWith('Pedir novo código'))!.trigger('click')
    await flushPromises()
    expect(second.get('[role="alert"]').text()).toContain('Muitas tentativas')
  })
})

it('sem nenhum número, não chama o servidor', async () => {
  const view = await submit('abc')
  expect(view.get('[role="alert"]').text()).toContain('só os números')
  expect(h.verifyOtp).not.toHaveBeenCalled()
})

it('app reaberto: o destino perdido cai no início, sem erro', async () => {
  const view = await submit('123456')
  expect(h.replace).toHaveBeenCalledExactlyOnceWith('/')
  expect(view.find('[role="alert"]').exists()).toBe(false)
})

it('destino guardado antes de haver e-mail (rota aberta de novo) vale para quem digita o código', async () => {
  saveNext('/org/o1/obras/p1/eap')
  await submit('123456')
  expect(h.replace).toHaveBeenCalledExactlyOnceWith('/org/o1/obras/p1/eap')
})

it('"Já tenho um código" entra com o e-mail digitado, sem pedir outro envio e sem guardar o e-mail', async () => {
  localStorage.clear()
  const view = mount(LoginView, { global: { stubs: { PageStamp: true } } })
  await view.findAll('button').find((b) => b.text() === 'Já tenho um código')!.trigger('click')
  const code = view.get('#codigo')
  const form = view.findAll('form').find((f) => f.find('#codigo').exists())!
  // A saída da tela depois do login não pode perguntar sobre texto não salvo.
  h.replace.mockImplementationOnce(() => { expect(hasUnsavedEdits()).toBe(false) })
  await code.setValue('123456')
  await form.trigger('submit')
  expect(view.get('[role="alert"]').text()).toContain('Digite o seu e-mail')
  await view.get('#email').setValue(email)
  expect(sessionStorage.length + localStorage.length).toBe(0)
  await form.trigger('submit')
  await flushPromises()
  expect(h.verifyOtp).toHaveBeenCalledExactlyOnceWith({ email, token: '123456', type: 'email' })
  expect(h.sendMagicLink).not.toHaveBeenCalled()
  expect(h.replace).toHaveBeenCalledOnce()
  expect(view.find('[role="alert"]').exists()).toBe(false)
  expect(sessionStorage.length + localStorage.length).toBe(0)
})

it('o campo do código fica inerte enquanto ele é conferido', async () => {
  let finish: (value: unknown) => void = () => {}
  h.verifyOtp.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  const view = mount(CodeSignIn, { props: { email } })
  await view.get('input').setValue('123456')
  await view.get('form').trigger('submit')
  expect(view.get('form').attributes('inert')).toBeDefined()
  finish(ok)
  await flushPromises()
  expect(view.get('form').attributes('inert')).toBeUndefined()
})

it('o e-mail e "Já tenho um código" ficam inertes enquanto o link é pedido', async () => {
  let finish: () => void = () => {}
  h.sendMagicLink.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve }))
  const view = mount(LoginView)
  await view.get('input').setValue(email)
  await view.get('form').trigger('submit')
  expect(view.get('form').attributes('inert')).toBeDefined()
  expect(view.get('form').text()).toContain('Já tenho um código')
  finish()
  await flushPromises()
  expect(view.text()).toContain('Link enviado para')
  expect(view.find('#codigo').exists()).toBe(true)
})

it('"Já tenho um código" abre o campo do código e leva o foco a ele', async () => {
  const view = mount(LoginView, { attachTo: document.body })
  await view.get('button.link').trigger('click')
  await flushPromises()
  expect(document.activeElement).toBe(view.get('#codigo').element)
  view.unmount()
})

it('errar o e-mail na primeira tentativa não apaga o retorno ao convite', async () => {
  // Convite aberto sem e-mail conhecido, só com a dica ("pe***@example.com").
  saveNext('/convite/abc', undefined, undefined, undefined, 'pe***@example.com')
  h.verifyOtp.mockRejectedValueOnce({ code: 'otp_expired', status: 403, message: 'Token has expired or is invalid' })
  const wrong = mount(CodeSignIn, { props: { email: 'outra@example.com' } })
  await wrong.get('input').setValue('123456')
  await wrong.get('form').trigger('submit')
  await flushPromises()
  expect(h.replace).not.toHaveBeenCalled()
  const right = mount(CodeSignIn, { props: { email } })
  await right.get('input').setValue('123456')
  await right.get('form').trigger('submit')
  await flushPromises()
  expect(h.replace).toHaveBeenCalledExactlyOnceWith('/convite/abc')
})

const storedPath = () => (JSON.parse(sessionStorage.getItem('obra360.postLoginNext') ?? 'null') as { path?: string } | null)?.path
const expired = { code: 'otp_expired', status: 403, message: 'Token has expired or is invalid' }

async function submitCode(address: string) {
  const view = mount(CodeSignIn, { props: { email: address } })
  await view.get('input').setValue('123456')
  await view.get('form').trigger('submit')
  await flushPromises()
}

it('e-mail errado que ainda casa com a dica do convite: a tentativa certa seguinte ainda volta ao convite', async () => {
  saveNext('/convite/abc', undefined, undefined, undefined, 'pe***@example.com')
  h.verifyOtp.mockRejectedValueOnce(expired)
  await submitCode('pessoa.errada@example.com')
  expect(h.replace).not.toHaveBeenCalled()
  await submitCode(email)
  expect(h.replace).toHaveBeenCalledExactlyOnceWith('/convite/abc')
})

it('destino sem dica: o e-mail errado não prende o destino a ele', async () => {
  saveNext('/convite/abc')
  h.verifyOtp.mockRejectedValueOnce(expired)
  await submitCode('outra@example.com')
  await submitCode(email)
  expect(h.replace).toHaveBeenCalledExactlyOnceWith('/convite/abc')
})

it('se o destino mudou durante a espera, a falha não o devolve ao valor antigo', async () => {
  saveNext('/convite/abc')
  h.verifyOtp.mockImplementationOnce(async () => {
    saveNext('/convite/outro', undefined, undefined, email)
    throw expired
  })
  await submitCode(email)
  expect(storedPath()).toBe('/convite/outro')
})

