import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { saveNext } from './next'
import { onCallbackPage } from './navigation'
import CodeSignIn from './CodeSignIn.vue'

const h = vi.hoisted(() => ({ verifyOtp: vi.fn(), replace: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => ({ replace: h.replace }) }))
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

it('sem nenhum número, não chama o servidor', async () => {
  const view = await submit('abc')
  expect(view.get('[role="alert"]').text()).toContain('só os números')
  expect(h.verifyOtp).not.toHaveBeenCalled()
})
