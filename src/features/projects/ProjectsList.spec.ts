import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import ProjectsList from './ProjectsList.vue'

const state = vi.hoisted(() => ({ failNext: false }))
vi.mock('./access', () => ({ workspaceAccess: async () => ({ staff: true, edit: true, manageUsers: false }) }))
vi.mock('@/services/supabase', () => {
  const rows = [{ id: 'p1', name: 'Obra DEMONSTRATIVA', code: 'D-1', status: 'in_progress', archived_at: null }]
  const query: object = new Proxy({}, {
    get: (_, prop) => {
      if (prop !== 'then') return () => query
      return (ok: (value: unknown) => unknown) => {
        const failed = state.failNext
        state.failNext = false
        return Promise.resolve(failed ? { data: null, count: null, error: new TypeError('Failed to fetch') }
          : { data: rows, count: rows.length, error: null }).then(ok)
      }
    },
  })
  return { supabase: { from: () => query } }
})
vi.mock('./ProjectAlerts.vue', () => ({ default: { template: '<span />' } }))

it('leitura que falha não diz "Nenhuma obra encontrada"; "Tentar de novo" relê e mostra as obras', async () => {
  state.failNext = true
  const view = mount(ProjectsList, { props: { orgId: 'org' }, global: { stubs: { RouterLink: RouterLinkStub } } })
  await flushPromises()
  expect(view.text()).toContain('Sem conexão com o servidor')
  expect(view.text()).not.toContain('Nenhuma obra encontrada.')
  await view.findAll('button').find((b) => b.text() === 'Tentar de novo')!.trigger('click')
  await flushPromises()
  expect(view.text()).toContain('Obra DEMONSTRATIVA')
  expect(view.text()).not.toContain('Sem conexão com o servidor')
  expect(view.findAll('button').some((b) => b.text() === 'Tentar de novo')).toBe(false)
  view.unmount()
})
