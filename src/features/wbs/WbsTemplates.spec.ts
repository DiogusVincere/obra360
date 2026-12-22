import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import WbsTemplates from './WbsTemplates.vue'

const api = vi.hoisted(() => ({
  listTemplates: vi.fn(async () => [{ id: 't1', name: 'Modelo DEMONSTRATIVO', description: null, is_demo: false }]),
  applyTemplate: vi.fn(), saveAsTemplate: vi.fn(), archiveTemplate: vi.fn(),
}))
vi.mock('./api', () => api)

it('salvar a EAP como modelo trava o formulário e o que foi digitado só é limpo no fim', async () => {
  const view = mount(WbsTemplates, {
    props: { orgId: 'org', projectId: 'p', groups: [], hasItems: true, reload: async () => {} },
  })
  await flushPromises()
  let finish: (value?: unknown) => void = () => {}
  api.saveAsTemplate.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  const forms = view.findAll('form')
  await forms[1]!.get('input').setValue('Meu modelo DEMONSTRATIVO')
  await forms[1]!.trigger('submit')
  expect(forms.map((form) => form.attributes('inert') !== undefined)).toEqual([true, true])
  finish('novo')
  await flushPromises()
  expect(forms.map((form) => form.attributes('inert') !== undefined)).toEqual([false, false])
})
