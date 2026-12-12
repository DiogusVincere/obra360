// Rede que não responde ou falha tarde, com o cliente real do Supabase (as repetições dele entram na conta).
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ReportsView from './ReportsView.vue'

const net = vi.hoisted(() => ({ fetch: (url: string): Promise<Response> => Promise.reject(new Error(`sem simulação: ${url}`)) }))
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'eng' } }) }))
vi.mock('@/services/supabase', async () => {
  const { createClient } = await import('@supabase/supabase-js')
  return { supabase: createClient('http://127.0.0.1:54321', 'anon', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (url: RequestInfo | URL) => net.fetch(String(url)) },
  }) }
})

const json = (rows: unknown) => new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } })
const report = (kind: string) => ({ id: kind, kind, period_start: '2026-12-01', period_end: '2026-12-07',
  generated_at: '2026-12-08T12:00:00Z', publish_to_client: false, withdrawn_at: null })
const answer = async (url: string) => json(url.includes('organization_members') ? [{ role: 'engineer', status: 'active' }]
  : url.includes('report_snapshots') ? [report('photo')] : [])
const open = () => mount(ReportsView, { props: { orgId: 'org', projectId: 'obra-a' }, global: { stubs: { RouterLink: true } } })

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }) })
afterEach(() => { vi.useRealTimers() })

it.each(['organization_members', 'report_snapshots'])('%s não responde: avisa, ignora a resposta tardia e deixa tentar de novo', async (table) => {
  let late!: (response: Response) => void
  net.fetch = (url) => url.includes(table) ? new Promise((resolve) => { late = resolve }) : answer(url)
  const view = open()
  await vi.advanceTimersByTimeAsync(14_000)
  expect(view.text()).toContain('Carregando relatórios…')
  await vi.advanceTimersByTimeAsync(2_000)
  expect(view.text()).not.toContain('Carregando relatórios…')
  expect(view.get('[role="alert"]').text()).toBe('O servidor não respondeu. Confira a internet e tente novamente.')
  expect(view.text()).not.toContain('Nenhum relatório gerado.')

  late(await answer(table))
  await vi.advanceTimersByTimeAsync(100)
  expect(view.findAll('article')).toHaveLength(0)

  net.fetch = answer
  await view.findAll('button').find((button) => button.text() === 'Tentar de novo')!.trigger('click')
  await vi.advanceTimersByTimeAsync(100)
  expect(view.findAll('article')).toHaveLength(1)
  expect(view.find('[role="alert"]').exists()).toBe(false)
  expect(view.text()).toContain('Gerar relatório PDF')
  view.unmount()
})

it('rede que falha: avisa depois das repetições da primeira leitura (7 s)', async () => {
  net.fetch = () => Promise.reject(new TypeError('Failed to fetch'))
  const view = open()
  await vi.advanceTimersByTimeAsync(7_100)
  expect(view.text()).not.toContain('Carregando relatórios…')
  expect(view.get('[role="alert"]').text()).toBe('Sem conexão com o servidor. Confira a internet e tente novamente.')
  view.unmount()
})

it('a resposta tardia de uma obra não aparece na outra', async () => {
  let late!: (response: Response) => void
  net.fetch = (url) => url.includes('report_snapshots') && url.includes('obra-a')
    ? new Promise((resolve) => { late = resolve }) : answer(url)
  const view = open()
  await vi.advanceTimersByTimeAsync(100)
  await view.setProps({ projectId: 'obra-b' })
  await vi.advanceTimersByTimeAsync(100)
  late(json([report('progress_monthly')]))
  await vi.advanceTimersByTimeAsync(20_000)
  expect(view.findAll('article h3').map((title) => title.text())).toEqual(['Relatório fotográfico'])
  expect(view.find('[role="alert"]').exists()).toBe(false)
  view.unmount()
})
