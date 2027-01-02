import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { reportStorage } from '@/features/reports/api'
import PortalAcknowledgment from './PortalAcknowledgment.vue'

const report = { id: 'relatorio', kind: 'photo', period_start: '2026-12-01', period_end: '2026-12-07',
  content_hash: 'hash', content_version: '1', can_acknowledge: true, acknowledged_at: null }
const { rpc, session } = vi.hoisted(() => ({ rpc: vi.fn(), session: { store: null as unknown as { user: { id: string } } } }))
vi.mock('@/services/supabase', () => ({ supabase: { rpc } }))
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))
vi.mock('@/features/auth/session', async () => {
  const { reactive } = await import('vue')
  session.store = reactive({ user: { id: 'cliente' } })
  return { useSessionStore: () => session.store }
})

beforeEach(() => {
  vi.restoreAllMocks()
  rpc.mockReset().mockResolvedValue({ data: [report], error: null })
})

it('"Carregar PDF" mantém o foco e ignora novo clique enquanto carrega', async () => {
  let fail!: (error: Error) => void
  const signedUrl = vi.spyOn(reportStorage, 'signedUrl').mockReturnValue(new Promise((_, reject) => { fail = reject }))
  const view = mount(PortalAcknowledgment, { props: { projectId: 'obra' }, attachTo: document.body })
  await flushPromises()
  const button = view.get('button')
  button.element.focus()
  await button.trigger('click')
  expect(button.text()).toBe('Carregando PDF…')
  expect(button.attributes('aria-disabled')).toBe('true')
  expect(button.attributes('disabled')).toBeUndefined()
  expect(document.activeElement).toBe(button.element)
  await button.trigger('click')
  expect(signedUrl).toHaveBeenCalledOnce()

  fail(new Error('falha DEMONSTRATIVA'))
  await flushPromises()
  expect(button.attributes('aria-disabled')).toBe('false')
  expect(view.get('[role="alert"]').text()).toBe('Não foi possível abrir o relatório.')
  view.unmount()
})

it('"Registrar ciência" que falha: o foco fica no botão, o erro é anunciado e dá para tentar de novo', async () => {
  vi.spyOn(reportStorage, 'signedUrl').mockResolvedValue('http://127.0.0.1:54321/pdf')
  vi.spyOn(reportStorage, 'download').mockResolvedValue(new Blob(['PDF DEMONSTRATIVO']))
  URL.createObjectURL = vi.fn(() => 'blob:demonstrativo')
  URL.revokeObjectURL = vi.fn()
  const view = mount(PortalAcknowledgment, { props: { projectId: 'obra' }, attachTo: document.body })
  await flushPromises()
  await view.get('button').trigger('click')
  await flushPromises()
  const link = view.get('a')
  link.element.addEventListener('click', (event) => event.preventDefault())
  await link.trigger('click')

  let finish!: (value: unknown) => void
  rpc.mockReset().mockReturnValue(new Promise((resolve) => { finish = resolve }))
  const button = view.get('button[aria-label^="Registrar ciência"]')
  ;(button.element as HTMLButtonElement).focus()
  await button.trigger('click')
  expect(button.attributes('aria-disabled')).toBe('true')
  expect(button.attributes('disabled')).toBeUndefined()
  await button.trigger('click')
  expect(rpc).toHaveBeenCalledOnce()

  finish({ data: null, error: { message: 'falha DEMONSTRATIVA' } })
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toBe('Não foi possível registrar ciência.')
  expect(document.activeElement).toBe(button.element)
  expect(button.attributes('aria-disabled')).toBe('false')
  await button.trigger('click')
  expect(rpc).toHaveBeenCalledTimes(2)
  view.unmount()
})

it('o PDF aberto fica quando a sessão é relida para a mesma pessoa e fecha quando a pessoa muda', async () => {
  vi.spyOn(reportStorage, 'signedUrl').mockResolvedValue('http://127.0.0.1:54321/pdf')
  vi.spyOn(reportStorage, 'download').mockResolvedValue(new Blob(['PDF DEMONSTRATIVO']))
  URL.createObjectURL = vi.fn(() => 'blob:demonstrativo')
  URL.revokeObjectURL = vi.fn()
  const view = mount(PortalAcknowledgment, { props: { projectId: 'obra' } })
  await flushPromises()
  await view.get('button').trigger('click')
  await flushPromises()
  expect(view.find('a').exists()).toBe(true)

  session.store.user = { id: 'cliente' }
  await flushPromises()
  expect(view.find('a').exists()).toBe(true)
  expect(URL.revokeObjectURL).not.toHaveBeenCalled()

  session.store.user = { id: 'outra-pessoa' }
  await flushPromises()
  expect(view.find('a').exists()).toBe(false)
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:demonstrativo')
  view.unmount()
})

// US-31: a tela diz o que é a ciência e o que ela não é.
it('US-31: ao lado do botão de ciência, o texto diz que ciência não é aprovação técnica nem aceite da obra', async () => {
  const view = mount(PortalAcknowledgment, { props: { projectId: 'obra' } })
  await flushPromises()
  const aviso = view.get(`#ack-notice-${report.id}`).text()
  expect(aviso).toContain('Ciência indica que você viu este conteúdo. Não é aprovação técnica nem aceite da obra.')
  expect(aviso).toContain('assinatura eletrônica simples (Lei 14.063/2020)')
  expect(aviso).toContain('não é laudo, não é assinatura qualificada e não substitui ART, RRT ou TRT')
  view.unmount()
})

it('ciência recusada porque o servidor não tem registro da abertura do PDF: a tela diz que abrir de novo resolve', async () => {
  vi.spyOn(reportStorage, 'signedUrl').mockResolvedValue('http://127.0.0.1:54321/pdf')
  vi.spyOn(reportStorage, 'download').mockResolvedValue(new Blob(['PDF DEMONSTRATIVO']))
  URL.createObjectURL = vi.fn(() => 'blob:demonstrativo')
  URL.revokeObjectURL = vi.fn()
  const view = mount(PortalAcknowledgment, { props: { projectId: 'obra' }, attachTo: document.body })
  await flushPromises()
  await view.get('button').trigger('click')
  await flushPromises()
  const link = view.get('a')
  link.element.addEventListener('click', (event) => event.preventDefault())
  await link.trigger('click')
  rpc.mockReset().mockResolvedValue({ data: null, error: { code: '55000', message: 'Abra o PDF do relatório antes' } })
  await view.get('button[aria-label^="Registrar ciência"]').trigger('click')
  await flushPromises()
  const alert = view.get('[role="alert"]').text()
  expect(alert).toContain('Abra o PDF do relatório antes de registrar ciência')
  expect(alert).toContain('toque de novo em "Carregar PDF"')
  view.unmount()
})
