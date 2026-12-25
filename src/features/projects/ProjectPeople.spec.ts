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

const linked = () => {
  api.listProjectLinks.mockResolvedValue({
    clients: [{ id: 'l1', client_id: 'c1', archived_at: null, clients: { name: 'Cliente DEMONSTRATIVO' } }],
    members: [{ id: 'l2', profile_id: 'm1', archived_at: null, can_update_services: false }],
  } as never)
}

it('obra arquivada: só desvincular (cliente e pessoa); vincular e a caixa de progresso ficam fora', async () => {
  linked()
  const view = mount(ProjectPeople, { props: { orgId: 'org', projectId: 'p', canEdit: true, archived: true } })
  await flushPromises()
  expect(view.findAll('button').filter((b) => b.text() === 'Desvincular')).toHaveLength(2)
  expect(view.findAll('form')).toHaveLength(0)
  expect(view.find('input[type="checkbox"]').exists()).toBe(false)
  await view.findAll('button').find((b) => b.text() === 'Desvincular')!.trigger('click')
  expect(api.setProjectClient).toHaveBeenCalledWith('org', 'p', 'c1', 'l1', true)
  view.unmount()
  api.listProjectLinks.mockResolvedValue({ clients: [], members: [] })
})

it('progresso recusado pelo servidor: a caixa volta ao valor gravado', async () => {
  linked()
  api.setProjectMemberCanUpdate.mockRejectedValueOnce(new Error('Você não tem permissão para esta ação.'))
  const view = mount(ProjectPeople, { props: { orgId: 'org', projectId: 'p', canEdit: true } })
  await flushPromises()
  const box = view.get('input[type="checkbox"]')
  await box.setValue(true)
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('permissão')
  expect((box.element as HTMLInputElement).checked).toBe(false)
  view.unmount()
  api.listProjectLinks.mockResolvedValue({ clients: [], members: [] })
})

it('vínculo gravado e lista que não recarrega: o aviso diz que gravou', async () => {
  const view = mount(ProjectPeople, { props: { orgId: 'org', projectId: 'p', canEdit: true } })
  await flushPromises()
  api.setProjectClient.mockResolvedValueOnce(undefined)
  api.listProjectLinks.mockRejectedValueOnce(new Error('Failed to fetch'))
  await view.findAll('select')[0]!.setValue('c1')
  await view.findAll('form')[0]!.trigger('submit')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toMatch(/Vínculo gravado.*recarregue a página antes de repetir/)
  view.unmount()
})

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

it('progresso gravado e releitura que falha: a caixa fica como a pessoa pôs', async () => {
  linked()
  api.setProjectMemberCanUpdate.mockResolvedValueOnce(undefined)
  const view = mount(ProjectPeople, { props: { orgId: 'org', projectId: 'p', canEdit: true } })
  await flushPromises()
  const box = view.get('input[type="checkbox"]')
  api.listProjectLinks.mockRejectedValueOnce(new Error('Failed to fetch'))
  await box.setValue(true)
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toMatch(/Vínculo gravado.*recarregue a página antes de repetir/)
  expect((box.element as HTMLInputElement).checked).toBe(true)
  view.unmount()
  api.listProjectLinks.mockResolvedValue({ clients: [], members: [] })
})
