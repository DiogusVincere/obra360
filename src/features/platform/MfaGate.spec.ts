import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import MfaGate from './MfaGate.vue'
import PlatformView from './PlatformView.vue'

const { mfa, rpc } = vi.hoisted(() => ({
  mfa: { getAuthenticatorAssuranceLevel: vi.fn(), listFactors: vi.fn(), enroll: vi.fn(), unenroll: vi.fn(), challengeAndVerify: vi.fn() },
  rpc: vi.fn(),
}))
vi.mock('@/services/supabase', () => ({ supabase: { auth: { mfa }, rpc } }))
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))

const factors = (totp: { id: string }[], unverified: string[] = []) => ({ error: null, data: { totp, all: [
  ...totp.map((f) => ({ ...f, factor_type: 'totp', status: 'verified' })),
  ...unverified.map((id) => ({ id, factor_type: 'totp', status: 'unverified' })),
] } })

beforeEach(() => {
  vi.clearAllMocks()
  URL.createObjectURL = vi.fn(() => 'blob:demonstrativo')
  URL.revokeObjectURL = vi.fn()
  mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({ error: null, data: { currentLevel: 'aal1' } })
  mfa.listFactors.mockResolvedValue(factors([{ id: 'fator' }]))
  mfa.unenroll.mockResolvedValue({ error: null })
  mfa.enroll.mockResolvedValue({ error: null, data: { id: 'novo',
    totp: { secret: 'SEGREDODEMONSTRATIVO', qr_code: 'data:image/svg+xml;utf-8,<svg><rect style="fill:black;stroke:none"/></svg>' } } })
  mfa.challengeAndVerify.mockResolvedValue({ error: null })
})

async function open() {
  const view = mount(MfaGate)
  await flushPromises()
  return view
}

it('sessão que já é aal2 (recarga) entra sem pedir código', async () => {
  mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({ error: null, data: { currentLevel: 'aal2' } })
  const view = await open()
  expect(view.emitted('verified')).toHaveLength(1)
  expect(mfa.listFactors).not.toHaveBeenCalled()
})

it('com fator cadastrado pede só o código; código errado não entra', async () => {
  mfa.challengeAndVerify.mockResolvedValueOnce({ error: { code: 'mfa_verification_failed' } })
  const view = await open()
  expect(view.find('img').exists()).toBe(false)
  await view.get('input').setValue('000000')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('Código não aceito')
  expect(view.emitted('verified')).toBeUndefined()

  await view.get('input').setValue('123456')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(mfa.challengeAndVerify).toHaveBeenLastCalledWith({ factorId: 'fator', code: '123456' })
  expect(view.emitted('verified')).toHaveLength(1)
  expect(mfa.enroll).not.toHaveBeenCalled()
})

it('sem fator: descarta o cadastro abandonado e mostra o QR code por blob: e o código em texto', async () => {
  mfa.listFactors.mockResolvedValue(factors([], ['abandonado']))
  const view = await open()
  expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: 'abandonado' })
  expect(view.get('img').attributes('src')).toBe('blob:demonstrativo')
  const image = vi.mocked(URL.createObjectURL).mock.calls[0]![0] as Blob
  expect(await image.text()).toBe('<svg><rect fill="black"/></svg>')
  expect(view.text()).toContain('SEGREDODEMONSTRATIVO')
  await view.get('input').setValue('123456')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'novo', code: '123456' })
  expect(view.emitted('verified')).toHaveLength(1)
})

it('o painel não pede nenhum dado antes do segundo fator', async () => {
  const view = mount(PlatformView, { global: { stubs: { PageStamp: true } } })
  await flushPromises()
  expect(view.find('#totp').exists()).toBe(true)
  expect(rpc).not.toHaveBeenCalled()
})

it('o formulário do código fica inerte enquanto ele é conferido', async () => {
  const view = await open()
  let finish: (value: unknown) => void = () => {}
  mfa.challengeAndVerify.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  await view.get('input').setValue('123456')
  await view.get('form').trigger('submit')
  expect(view.get('form').attributes('inert')).toBeDefined()
  finish({ error: null })
  await flushPromises()
  expect(view.get('form').attributes('inert')).toBeUndefined()
})

it('se a conferência do código lançar erro, o formulário solta e avisa', async () => {
  const view = await open()
  mfa.challengeAndVerify.mockRejectedValueOnce(new Error('rede'))
  await view.get('input').setValue('123456')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.get('form').attributes('inert')).toBeUndefined()
  expect(view.get('[role="alert"]').text()).toContain('Não foi possível conferir o código')
})
