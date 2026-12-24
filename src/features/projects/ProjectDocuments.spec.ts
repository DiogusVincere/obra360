import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import ProjectDocuments from './ProjectDocuments.vue'

const h = vi.hoisted(() => ({ put: vi.fn() }))
vi.mock('./storage', () => ({ documentStorage: { put: h.put, getSignedUrl: vi.fn() } }))
vi.mock('@/services/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ order: async () => ({ data: [], error: null }) }) }) }) }) },
}))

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
