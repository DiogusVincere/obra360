import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openRdoPdfLink, rdoPdfStorage } from './pdf'
import RdoPdfExport from './RdoPdfExport.vue'

vi.mock('./pdf', () => ({
  RDO_PDF_LINK_TTL_MS: 5 * 60_000,
  openRdoPdfLink: vi.fn(),
  rdoPdfStorage: { exportPeriod: vi.fn() },
}))

const sha256 = 'a'.repeat(64)
const pdf = (n: number) => ({ url: `https://demo.invalid/rdo/${n}?token=demo`, sha256 })
const noReports = new Error('Nenhum RDO fechado nesse período')
let view: VueWrapper

beforeEach(() => vi.mocked(rdoPdfStorage.exportPeriod).mockReset())
afterEach(() => {
  view?.unmount()
  vi.useRealTimers()
  vi.mocked(openRdoPdfLink).mockReset()
})

function open(online = true) {
  view = mount(RdoPdfExport, { props: { orgId: 'org', projectId: 'obra', date: '2026-11-02', online } })
  return view
}

it('gera o PDF do período, anuncia em role="status" e avisa a validade de 5 minutos', async () => {
  vi.mocked(rdoPdfStorage.exportPeriod).mockResolvedValue(pdf(1))
  open()
  await view.find('form').trigger('submit')
  await flushPromises()
  expect(rdoPdfStorage.exportPeriod).toHaveBeenCalledWith({ orgId: 'org', projectId: 'obra', from: '2026-11-02', to: '2026-11-02' })
  expect(view.get('[role="status"]').text()).toContain('vale 5 minutos')
  expect(view.get('a').attributes('href')).toBe(pdf(1).url)
  expect(view.text()).toContain(sha256)
  expect(view.text()).toContain('Código de verificação do arquivo PDF (SHA-256). Ele confirma que este arquivo não foi alterado; é diferente do código de cada RDO impresso no documento.')
  expect(view.get('a').attributes('target')).toBe('_blank')
  expect(view.get('a').attributes('rel')).toBe('noopener noreferrer')
})

it('mostra o erro da exportação em role="alert"', async () => {
  vi.mocked(rdoPdfStorage.exportPeriod).mockRejectedValueOnce(noReports)
  open()
  await view.find('form').trigger('submit')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toBe('Nenhum RDO fechado nesse período')
  expect(view.find('a').exists()).toBe(false)
})

it('recusa período acima de 31 dias sem chamar o servidor', async () => {
  open()
  await view.findAll('input')[0]!.setValue('2026-09-01')
  await view.find('form').trigger('submit')
  await flushPromises()
  expect(rdoPdfStorage.exportPeriod).not.toHaveBeenCalled()
  expect(view.get('[role="alert"]').text()).toBe('Selecione um período de até 31 dias.')
})

it('avisa o limite de 31 dias antes do clique e separa os erros de data', async () => {
  open()
  expect(view.text()).toContain('no máximo 31 dias')
  await view.findAll('input')[0]!.setValue('2026-09-01')
  expect(view.text()).toContain('Selecione um período de até 31 dias.')
  expect(view.get('button').attributes('disabled')).toBeDefined()
  await view.findAll('input')[0]!.setValue('2026-11-03')
  expect(view.text()).toContain('A data final não pode ser anterior à inicial.')
  await view.findAll('input')[0]!.setValue('')
  expect(view.text()).toContain('Informe datas válidas no período.')
  await view.find('form').trigger('submit')
  await flushPromises()
  expect(rdoPdfStorage.exportPeriod).not.toHaveBeenCalled()
})

it('sem internet o botão fica desabilitado e nada é pedido', async () => {
  open(false)
  expect(view.get('button').attributes('disabled')).toBeDefined()
  await view.find('form').trigger('submit')
  expect(rdoPdfStorage.exportPeriod).not.toHaveBeenCalled()
  expect(view.text()).toContain('Conecte-se à internet')
})

it('trocar o período descarta o link anterior', async () => {
  vi.mocked(rdoPdfStorage.exportPeriod).mockResolvedValue(pdf(1))
  open()
  await view.find('form').trigger('submit')
  await flushPromises()
  await view.findAll('input')[1]!.setValue('2026-11-03')
  expect(view.find('a').exists()).toBe(false)
  expect(view.get('[role="status"]').text()).toBe('')
})

it('link válido abre direto, sem gerar de novo', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.mocked(rdoPdfStorage.exportPeriod).mockResolvedValue(pdf(1))
  open()
  await view.find('form').trigger('submit')
  await flushPromises()
  vi.advanceTimersByTime(4 * 60_000)
  // O jsdom não navega; aqui só importa que o componente não intercepte o clique.
  let intercepted: boolean | null = null
  view.get('a').element.addEventListener('click', (event) => {
    intercepted = event.defaultPrevented
    event.preventDefault()
  })
  await view.get('a').trigger('click')
  await flushPromises()
  expect(intercepted).toBe(false)
  expect(rdoPdfStorage.exportPeriod).toHaveBeenCalledTimes(1)
  expect(openRdoPdfLink).not.toHaveBeenCalled()
})

it('link vencido gera um novo link do mesmo período e segue para ele', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.mocked(rdoPdfStorage.exportPeriod).mockResolvedValueOnce(pdf(1)).mockResolvedValueOnce(pdf(2))
  open()
  await view.find('form').trigger('submit')
  await flushPromises()
  vi.advanceTimersByTime(5 * 60_000)
  await view.get('a').trigger('click')
  await flushPromises()
  expect(rdoPdfStorage.exportPeriod).toHaveBeenCalledTimes(2)
  expect(openRdoPdfLink).toHaveBeenCalledWith(pdf(2).url)
  expect(view.get('a').attributes('href')).toBe(pdf(2).url)
})

it('link vencido sem internet não abre o link velho e pede para gerar de novo', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.mocked(rdoPdfStorage.exportPeriod).mockResolvedValueOnce(pdf(1))
  open()
  await view.find('form').trigger('submit')
  await flushPromises()
  vi.advanceTimersByTime(5 * 60_000)
  await view.setProps({ online: false })
  await view.get('a').trigger('click')
  await flushPromises()
  expect(rdoPdfStorage.exportPeriod).toHaveBeenCalledTimes(1)
  expect(openRdoPdfLink).not.toHaveBeenCalled()
  expect(view.find('a').exists()).toBe(false)
  expect(view.get('[role="alert"]').text()).toContain('sem internet')
})
