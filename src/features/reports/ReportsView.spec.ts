import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { openLinkHint } from '@/shared/lib/unsavedEdits'
import ReportsView from './ReportsView.vue'

const link = (id: string, report: string, expires_at: string) =>
  ({ id, report_snapshot_id: report, expires_at, revoked_at: null, access_count: 0 })
// Mesmo tipo e período: o segundo é a correção do primeiro.
const report = (id: string, generated_at: string) =>
  ({ id, kind: 'progress_weekly', period_start: '2026-12-01', period_end: '2026-12-07', generated_at, publish_to_client: true, withdrawn_at: null })

vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'eng' } }) }))
vi.mock('@/services/supabase', () => {
  const member: object = new Proxy({}, { get: (_, prop) => prop === 'maybeSingle'
    ? async () => ({ data: { role: 'engineer', status: 'active' }, error: null })
    : prop === 'then' ? undefined : () => member })
  return { supabase: { from: () => member } }
})
vi.mock('./api', async (original) => ({
  ...await original<typeof import('./api')>(),
  listReports: async () => [report('r2', '2026-12-09T12:00:00Z'), report('r1', '2026-12-08T12:00:00Z')],
  createReportLink: async () => 'https://exemplo.test/relatorio#DEMONSTRATIVO',
  listReportLinks: async () => [link('l1', 'r1', '2026-12-20T12:00:00Z'), link('l2', 'r1', '2026-12-21T12:00:00Z'),
    link('l3', 'r2', '2026-12-20T12:00:00Z')],
}))

it('cada botão da lista tem nome próprio, que começa pelo texto visível', async () => {
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const buttons = view.findAll('article button')
  expect(buttons).toHaveLength(9)
  const names = buttons.map((button) => {
    const name = button.attributes('aria-label') ?? ''
    expect(name.startsWith(button.text())).toBe(true)
    return name
  })
  expect(new Set(names).size).toBe(names.length)
  expect(names).toContain('Revogar link válido até 20/12/2026, 09:00: Relatório semanal de andamento, 01/12/2026 a 07/12/2026, '
    + 'gerado em 08/12/2026, 09:00')
  const inputs = view.findAll('article input[type="number"]').map((input) => input.attributes('aria-label'))
  expect(inputs.every((name) => name?.startsWith('Validade em dias'))).toBe(true)
  expect(new Set(inputs).size).toBe(2)
  view.unmount()
})

it('link recém-gerado não some numa atualização sem aviso', async () => {
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  expect(openLinkHint()).toBe('')
  await view.get('article form').trigger('submit')
  await flushPromises()
  expect(openLinkHint()).toContain('Copie antes o link')
  view.unmount()
  expect(openLinkHint()).toBe('')
})
