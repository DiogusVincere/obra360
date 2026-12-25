import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { handleNeedReload, reloadBlocked, resetPwaForTests } from '@/app/pwa'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import SharedReportView from './SharedReportView.vue'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@/services/supabase', () => ({ supabase: { functions: { invoke } } }))
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))
const route = vi.hoisted(() => ({ hash: '' }))
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ replace: vi.fn() }) }))

let view: VueWrapper
beforeEach(() => { invoke.mockReset() })
afterEach(() => { view.unmount() })

function open(token: string) {
  route.hash = `#${token}`
  view = mount(SharedReportView, { attachTo: document.body })
  return view.get('button')
}

const unavailable = () => ({ data: null, error: Object.assign(new Error('non-2xx'), {
  context: new Response(JSON.stringify({ message: 'Link indisponível' }), { status: 404 }),
}) })

it('outra aba atualiza o app: o relatório aberto não recarrega sozinho; sem link aberto, recarrega', () => {
  const reload = vi.fn()
  open('a'.repeat(64))
  handleNeedReload(reload)
  expect(reload).not.toHaveBeenCalled()
  expect(reloadBlocked.value).toBe(true)
  expect(hasUnsavedEdits()).toBe(false) // fechar a aba não pergunta sobre edição
  view.unmount()
  handleNeedReload(reload)
  expect(reload).toHaveBeenCalledOnce()
  resetPwaForTests()
})

it('mantém o foco no botão e ignora novo clique enquanto o relatório carrega', async () => {
  let finish!: (value: unknown) => void
  invoke.mockReturnValue(new Promise((resolve) => { finish = resolve }))
  const button = open('a'.repeat(64))
  button.element.focus()
  await button.trigger('click')
  expect(button.attributes('aria-disabled')).toBe('true')
  expect(button.attributes('disabled')).toBeUndefined()
  expect(document.activeElement).toBe(button.element)
  await button.trigger('click')
  expect(invoke).toHaveBeenCalledOnce()

  finish(unavailable())
  await flushPromises()
  expect(button.attributes('aria-disabled')).toBe('false')
})

it('link recusado pelo servidor ou malformado: mesma orientação, sem dizer o motivo', async () => {
  const message = 'Link indisponível. Peça um novo link à construtora.'
  invoke.mockResolvedValue(unavailable())
  await open('a'.repeat(64)).trigger('click')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe(message))
  view.unmount()

  await open('invalido').trigger('click')
  expect(view.get('[role="alert"]').text()).toBe(message)
  expect(invoke).toHaveBeenCalledOnce()
})

it('link válido: baixa o PDF e oferece o link para abrir o arquivo', async () => {
  const path = '/storage/v1/object/sign/org-files/org/00000000-0000-0000-0000-000000000001/project/00000000-0000-0000-0000-000000000002'
    + '/reports/00000000-0000-0000-0000-000000000003/display'
  invoke.mockResolvedValue({ data: { path: `${path}?token=assinatura-demonstrativa` }, error: null })
  const fetched = vi.fn<(url: string) => Promise<Response>>(async () => new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }))
  vi.stubGlobal('fetch', fetched)
  const createUrl = vi.fn(() => 'blob:pdf-demonstrativo')
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() }))
  const token = 'a'.repeat(64)
  const button = open(token)
  await button.trigger('click')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toBe('')
  await vi.waitFor(() => expect(view.find('a[target="_blank"]').exists()).toBe(true))
  expect(invoke).toHaveBeenCalledWith('report-pdf', { body: { action: 'shared', token } })
  expect(fetched.mock.calls[0]![0]).toBe(`http://127.0.0.1:54321${path}?token=assinatura-demonstrativa`)
  const link = view.get('a[target="_blank"]')
  expect(link.attributes('href')).toBe('blob:pdf-demonstrativo')
  expect(link.attributes('rel')).toBe('noopener noreferrer')
  expect(view.get('[role="status"]').text()).toContain('PDF pronto')
  expect(view.get('[role="alert"]').text()).toBe('')
  expect(button.text()).toBe('Renovar acesso')
  vi.unstubAllGlobals()
})
