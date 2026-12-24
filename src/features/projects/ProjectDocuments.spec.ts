import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import ProjectDocuments from './ProjectDocuments.vue'

const h = vi.hoisted(() => ({ put: vi.fn(), docs: [] as unknown[], failList: false }))
vi.mock('./storage', () => ({ documentStorage: { put: h.put, getSignedUrl: vi.fn() } }))
vi.mock('@/services/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ order: async () => (h.failList ? { data: null, error: new Error('Failed to fetch') } : { data: h.docs, error: null }) }) }) }) }) },
}))

it('PDF gravado e lista que não recarrega: o aviso diz que gravou e que não deve enviar de novo', async () => {
  const view = mount(ProjectDocuments, { props: { orgId: 'org', projectId: 'p', canEdit: true } })
  await flushPromises()
  Object.defineProperty(view.get('input[type="file"]').element, 'files', { value: [new File(['%PDF'], 'DEMONSTRATIVO.pdf', { type: 'application/pdf' })], configurable: true })
  await view.get('input[maxlength="240"]').setValue('Documento DEMONSTRATIVO')
  h.put.mockImplementationOnce(async () => { h.failList = true; return 'v' })
  await view.get('form').trigger('submit')
  await flushPromises()
  h.failList = false
  expect(view.get('[role="alert"]').text()).toMatch(/O PDF foi gravado.*recarregue a página antes de repetir/)
  view.unmount()
})

it('o formulário de envio do PDF fica inerte enquanto o arquivo sobe', async () => {
  const view = mount(ProjectDocuments, { props: { orgId: 'org', projectId: 'p', canEdit: true } })
  await flushPromises()
  let finish: (value?: unknown) => void = () => {}
  h.put.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  const file = new File(['%PDF'], 'DEMONSTRATIVO.pdf', { type: 'application/pdf' })
  const input = view.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await view.get('input[maxlength="240"]').setValue('Documento DEMONSTRATIVO')
  const form = view.get('form')
  const sending = form.trigger('submit')
  await vi.waitFor(() => expect(form.attributes('inert')).toBeDefined())
  finish()
  await sending
  await flushPromises()
  expect(form.attributes('inert')).toBeUndefined()
})

it('reenvio do mesmo formulário repete o id do pedido; outro campo ou outro envio, id novo', async () => {
  h.put.mockReset()
  const view = mount(ProjectDocuments, { props: { orgId: 'org', projectId: 'p', canEdit: true } })
  await flushPromises()
  const file = new File(['%PDF'], 'DEMONSTRATIVO.pdf', { type: 'application/pdf' })
  Object.defineProperty(view.get('input[type="file"]').element, 'files', { value: [file], configurable: true })
  await view.get('input[maxlength="240"]').setValue('Documento DEMONSTRATIVO')
  h.put.mockRejectedValueOnce(new Error('Falha de rede')).mockRejectedValueOnce(new Error('Falha de rede')).mockResolvedValue('v')
  const ids = async () => { await view.get('form').trigger('submit'); await flushPromises(); return h.put.mock.lastCall?.[0].requestId }
  const first = await ids()
  expect(await ids()).toBe(first)
  await view.get('input[maxlength="240"]').setValue('Outro documento DEMONSTRATIVO')
  const changed = await ids()
  expect(changed).not.toBe(first)
  expect(await ids()).not.toBe(changed)
  // Troca de obra com o formulário igual: outro pedido (a versão da obra anterior não volta como se fosse desta).
  h.put.mockRejectedValueOnce(new Error('Falha de rede'))
  const before = await ids()
  await view.setProps({ projectId: 'outra' })
  await flushPromises()
  expect(await ids()).not.toBe(before)
})

it('resposta perdida e o mesmo arquivo escolhido de novo repete o id do pedido; outro arquivo, id novo', async () => {
  h.put.mockReset()
  const view = mount(ProjectDocuments, { props: { orgId: 'org', projectId: 'p', canEdit: true } })
  await flushPromises()
  const input = view.get('input[type="file"]')
  const pick = async (file: File | null) => {
    Object.defineProperty(input.element, 'files', { value: file ? [file] : [], configurable: true })
    await input.trigger('change')
  }
  const pdf = (name: string, lastModified = 1_700_000_000_000) => new File(['%PDF'], name, { type: 'application/pdf', lastModified })
  await pick(pdf('DEMONSTRATIVO.pdf'))
  await view.get('input[maxlength="240"]').setValue('Documento DEMONSTRATIVO')
  h.put.mockRejectedValue(new Error('Falha de rede'))
  const send = async () => { await view.get('form').trigger('submit'); await flushPromises(); return h.put.mock.lastCall?.[0].requestId }
  const first = await send()
  // A pessoa cancela a janela (campo vazio) e escolhe o mesmo arquivo: é o mesmo pedido.
  await pick(null)
  await pick(pdf('DEMONSTRATIVO.pdf'))
  expect(await send()).toBe(first)
  await pick(pdf('DEMONSTRATIVO.pdf', 1_700_000_999_000))
  expect(await send()).not.toBe(first)
})

it('servidor diz que o arquivo mudou: a próxima tentativa vai com id novo', async () => {
  h.put.mockReset()
  const view = mount(ProjectDocuments, { props: { orgId: 'org', projectId: 'p', canEdit: true } })
  await flushPromises()
  const file = new File(['%PDF'], 'DEMONSTRATIVO.pdf', { type: 'application/pdf' })
  Object.defineProperty(view.get('input[type="file"]').element, 'files', { value: [file], configurable: true })
  await view.get('input[maxlength="240"]').setValue('Documento DEMONSTRATIVO')
  h.put.mockRejectedValueOnce(new Error('O arquivo mudou depois do primeiro envio. Escolha o arquivo de novo e envie.')).mockResolvedValue('v')
  await view.get('form').trigger('submit'); await flushPromises()
  const first = h.put.mock.lastCall?.[0].requestId
  expect(view.text()).toContain('O arquivo mudou depois do primeiro envio')
  await view.get('form').trigger('submit'); await flushPromises()
  expect(h.put.mock.lastCall?.[0].requestId).not.toBe(first)
})

const MUDOU = 'O arquivo mudou depois do primeiro envio. Escolha o arquivo de novo e envie.'
const gravado = { id: 'd1', title: 'Documento DEMONSTRATIVO', category: 'other', archived_at: null, visible_to_client: false,
  published_version_id: null, document_versions: [] }
async function enviarComMudanca(documentId: string) {
  h.put.mockReset()
  h.put.mockRejectedValueOnce(new Error(MUDOU))
  const view = mount(ProjectDocuments, { props: { orgId: 'org', projectId: 'p', canEdit: true } })
  await flushPromises()
  h.docs = [gravado] // o primeiro envio foi gravado: a lista nova traz o documento
  const file = new File(['%PDF'], 'DEMONSTRATIVO.pdf', { type: 'application/pdf' })
  Object.defineProperty(view.get('input[type="file"]').element, 'files', { value: [file], configurable: true })
  if (documentId) await view.get('select').setValue(documentId)
  else await view.get('input[maxlength="240"]').setValue('Documento DEMONSTRATIVO')
  await view.get('form').trigger('submit')
  await flushPromises()
  return view
}

it('arquivo mudou, enviado como "Criar documento": a lista é relida e a mensagem manda escolher "Nova versão de …", sem escolher sozinha', async () => {
  h.docs = []
  const view = await enviarComMudanca('')
  const select = view.get('select')
  expect(select.findAll('option').map((o) => o.text())).toContain('Nova versão de Documento DEMONSTRATIVO')
  expect((select.element as HTMLSelectElement).value).toBe('')
  const texto = view.text()
  expect(texto).toContain('O primeiro envio foi gravado')
  expect(texto).toContain('"Nova versão de Documento DEMONSTRATIVO" em "Documento"')
  h.docs = []
  view.unmount()
})

it('arquivo mudou, enviado como nova versão: a mensagem de sempre basta e a escolha fica', async () => {
  h.docs = [gravado]
  const view = await enviarComMudanca('d1')
  expect(view.text()).toContain(MUDOU)
  expect(view.text()).not.toContain('O primeiro envio foi gravado')
  expect((view.get('select').element as HTMLSelectElement).value).toBe('d1')
  h.docs = []
  view.unmount()
})

it('arquivo mudou e a releitura da lista falha: a mensagem original continua', async () => {
  h.docs = []
  h.failList = false
  h.put.mockReset()
  h.put.mockRejectedValueOnce(new Error(MUDOU))
  const view = mount(ProjectDocuments, { props: { orgId: 'org', projectId: 'p', canEdit: true } })
  await flushPromises()
  h.failList = true
  const file = new File(['%PDF'], 'DEMONSTRATIVO.pdf', { type: 'application/pdf' })
  Object.defineProperty(view.get('input[type="file"]').element, 'files', { value: [file], configurable: true })
  await view.get('input[maxlength="240"]').setValue('Documento DEMONSTRATIVO')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.text()).toContain(MUDOU)
  expect(view.text()).not.toContain('O primeiro envio foi gravado')
  h.failList = false
  view.unmount()
})
