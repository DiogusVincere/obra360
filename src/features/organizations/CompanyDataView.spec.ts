import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { validateCompanyData } from './rules'
import CompanyDataView from './CompanyDataView.vue'

// Dados DEMONSTRATIVO; a API do Supabase fica simulada.
const perms = vi.hoisted(() => vi.fn())
const company = vi.hoisted(() => vi.fn())
const update = vi.hoisted(() => vi.fn())
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'admin' } }) }))
vi.mock('./api', () => ({ myPermissions: perms, getCompanyData: company, updateCompanyData: update }))

const mountView = () => mount(CompanyDataView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true, PageStamp: true } } })

beforeEach(() => {
  perms.mockReset().mockResolvedValue({ memberId: 'm', role: 'admin', canManageUsers: true })
  company.mockReset().mockResolvedValue({ name: 'Construtora DEMONSTRATIVO', legal_name: null, cnpj: null })
  update.mockReset().mockResolvedValue(undefined)
})

it('admin salva razão social e CNPJ com pontuação: grava sem a pontuação', async () => {
  const view = mountView()
  await flushPromises()
  expect(view.text()).toContain('Construtora DEMONSTRATIVO')
  await view.get('#empresa-razao').setValue('  Construtora DEMONSTRATIVO Ltda  ')
  await view.get('#empresa-cnpj').setValue('11.222.333/0001-81')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(update).toHaveBeenCalledWith('org', { legal_name: 'Construtora DEMONSTRATIVO Ltda', cnpj: '11222333000181' })
  expect(view.text()).toContain('Dados da empresa salvos.')
  view.unmount()
})

it('quem não é admin vê a recusa e nenhum formulário', async () => {
  perms.mockResolvedValue({ memberId: 'm', role: 'engineer', canManageUsers: false })
  const view = mountView()
  await flushPromises()
  expect(view.find('form').exists()).toBe(false)
  expect(view.text()).toContain('Só o administrador da empresa pode corrigir a razão social e o CNPJ.')
  view.unmount()
})

it('CNPJ incompleto avisa no campo e não envia', async () => {
  const view = mountView()
  await flushPromises()
  await view.get('#empresa-cnpj').setValue('11.222.333/0001')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(update).not.toHaveBeenCalled()
  expect(view.get('#empresa-cnpj').attributes('aria-invalid')).toBe('true')
  expect(view.get('#erro-cnpj').text()).toContain('14 posições')
  view.unmount()
})

it('falha ao salvar mantém o que foi digitado e mostra o erro', async () => {
  update.mockRejectedValue(new Error('Falha DEMONSTRATIVA'))
  const view = mountView()
  await flushPromises()
  await view.get('#empresa-razao').setValue('Razão DEMONSTRATIVA')
  await view.get('#empresa-cnpj').setValue('11222333000181')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect((view.get('#empresa-razao').element as HTMLInputElement).value).toBe('Razão DEMONSTRATIVA')
  expect((view.get('#empresa-cnpj').element as HTMLInputElement).value).toBe('11222333000181')
  expect(view.get('[role="alert"].error').text()).toContain('Falha DEMONSTRATIVA')
  expect(view.text()).not.toContain('Dados da empresa salvos.')
  view.unmount()
})

it('CNPJ alfanumérico: aceita letras, passa para maiúsculas e recusa letra nos dígitos verificadores', () => {
  expect(validateCompanyData({ legalName: '', cnpj: '12.abc.345/01de-35' })).toEqual({ ok: true, value: { legal_name: null, cnpj: '12ABC34501DE35' } })
  expect(validateCompanyData({ legalName: '', cnpj: '12ABC34501DE3X' }).ok).toBe(false)
  expect(validateCompanyData({ legalName: '', cnpj: '12ABC34501DE3' }).ok).toBe(false)
})

it('campos vazios gravam nulo', () => {
  expect(validateCompanyData({ legalName: '  ', cnpj: '' })).toEqual({ ok: true, value: { legal_name: null, cnpj: null } })
})
