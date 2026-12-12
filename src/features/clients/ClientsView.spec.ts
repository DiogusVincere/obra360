import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import ClientsView from './ClientsView.vue'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: true, manageUsers: true }) }))
vi.mock('@/services/supabase', () => {
  const list: object = new Proxy({}, {
    get: (_, prop) => prop === 'then'
      ? (ok: (value: unknown) => unknown) => Promise.resolve({ data: [], count: 0, error: null }).then(ok)
      : () => list,
  })
  return { supabase: { from: () => list, rpc } }
})

it('cadastro digitado conta como não salvo até salvar ou cancelar', async () => {
  const view = mount(ClientsView, { props: { orgId: 'org' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const button = (label: string) => view.findAll('button').find((b) => b.text() === label)!
  await button('Novo cliente').trigger('click')
  expect(hasUnsavedEdits()).toBe(false)
  await view.get('textarea').setValue('Observação DEMONSTRATIVA')
  expect(hasUnsavedEdits()).toBe(true)
  await button('Cancelar').trigger('click')
  expect(hasUnsavedEdits()).toBe(false)

  await button('Novo cliente').trigger('click')
  await view.get('section input').setValue('Cliente DEMONSTRATIVO')
  rpc.mockResolvedValueOnce({ error: new Error('sem rede') })
  await view.get('section form').trigger('submit')
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(true)
  rpc.mockResolvedValueOnce({ error: null })
  await view.get('section form').trigger('submit')
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(false)
  view.unmount()
})
