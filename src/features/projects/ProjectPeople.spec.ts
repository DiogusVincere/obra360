import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import ProjectPeople from './ProjectPeople.vue'

const api = vi.hoisted(() => ({
  listProjectLinks: vi.fn(async () => ({ clients: [], members: [] })),
  listAvailableProjectClients: vi.fn(async () => [{ id: 'c1', name: 'Cliente DEMONSTRATIVO' }]),
  listAvailableProjectMembers: vi.fn(async () => [{ id: 'm1', name: 'Pessoa DEMONSTRATIVA' }]),
  setProjectClient: vi.fn(), setProjectMember: vi.fn(), setProjectMemberCanUpdate: vi.fn(),
}))
vi.mock('./api', () => api)

it('os formulários de vínculo ficam inertes enquanto o vínculo é gravado', async () => {
  const view = mount(ProjectPeople, { props: { orgId: 'org', projectId: 'p', canEdit: true } })
  await flushPromises()
  let finish: () => void = () => {}
  api.setProjectClient.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve }))
  await view.findAll('select')[0]!.setValue('c1')
  const forms = view.findAll('form')
  await forms[0]!.trigger('submit')
  expect(forms.map((form) => form.attributes('inert') !== undefined)).toEqual([true, true])
  finish()
  await flushPromises()
  expect(forms.map((form) => form.attributes('inert') !== undefined)).toEqual([false, false])
})
