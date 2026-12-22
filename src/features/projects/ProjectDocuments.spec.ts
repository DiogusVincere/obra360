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
