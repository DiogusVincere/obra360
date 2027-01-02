import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { openLinkHint } from '@/shared/lib/unsavedEdits'
import ReportsView from './ReportsView.vue'

const link = (id: string, report: string, expires_at: string) =>
  ({ id, report_snapshot_id: report, expires_at, revoked_at: null, access_count: 0 })
// Mesmo tipo e período: o segundo é a correção do primeiro.
const report = (id: string, generated_at: string) =>
  ({ id, kind: 'progress_weekly', period_start: '2026-12-01', period_end: '2026-12-07', generated_at, publish_to_client: true, withdrawn_at: null })

vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))
const session = vi.hoisted(() => ({ store: null as unknown as { user: { id: string } } }))
vi.mock('@/features/auth/session', async () => {
  const { reactive } = await import('vue')
  session.store = reactive({ user: { id: 'eng' } })
  return { useSessionStore: () => session.store }
})
const projectRow = vi.hoisted(() => ({ archived_at: null as string | null, status: 'in_progress', fail: false }))
vi.mock('@/services/supabase', () => {
  const member: object = new Proxy({}, { get: (_, prop) => prop === 'maybeSingle'
    ? async () => ({ data: { role: 'engineer', status: 'active' }, error: null })
    : prop === 'then' ? undefined : () => member })
  const project: object = new Proxy({}, { get: (_, prop) => prop === 'maybeSingle'
    ? async () => (projectRow.fail ? { data: null, error: new Error('falhou') } : { data: { ...projectRow }, error: null })
    : prop === 'then' ? undefined : () => project })
  return { supabase: { from: (table: string) => (table === 'projects' ? project : member) } }
})
const createLink = vi.hoisted(() => vi.fn<(report: string, days: number) => Promise<string>>(async () => 'http://127.0.0.1/r#token-demonstrativo'))
vi.mock('./api', async (original) => ({
  ...await original<typeof import('./api')>(),
  listReports: async () => [report('r2', '2026-12-09T12:00:00Z'), report('r1', '2026-12-08T12:00:00Z')],
  createReportLink: createLink,
  listReportLinks: async () => [link('l1', 'r1', '2026-12-20T12:00:00Z'), link('l2', 'r1', '2026-12-21T12:00:00Z'),
    link('l3', 'r2', '2026-12-20T12:00:00Z')],
}))

// O estado da obra simulada volta ao normal antes de cada teste (e não só no fim, onde uma falha o deixaria sujo).
beforeEach(() => { projectRow.archived_at = null; projectRow.status = 'in_progress'; projectRow.fail = false })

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

it('o link recém-criado fica quando a sessão é relida para a mesma pessoa e some quando a pessoa muda', async () => {
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  await view.get('article form').trigger('submit')
  await flushPromises()
  expect(view.html()).toContain('token-demonstrativo')

  session.store.user = { id: 'eng' }
  await flushPromises()
  expect(view.html()).toContain('token-demonstrativo')

  session.store.user = { id: 'outra-pessoa' }
  await flushPromises()
  expect(view.html()).not.toContain('token-demonstrativo')
  view.unmount()
})

it('"Abrir PDF" some antes de o link de 60 s vencer; carregar de novo traz outro link', async () => {
  vi.useFakeTimers()
  const api = await import('./api')
  const signed = vi.spyOn(api.reportStorage, 'signedUrl')
    .mockResolvedValueOnce('http://127.0.0.1/pdf-demonstrativo-1').mockResolvedValueOnce('http://127.0.0.1/pdf-demonstrativo-2')
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const openLink = () => view.findAll('a').find((a) => a.text() === 'Abrir PDF')
  const load = async () => {
    await view.findAll('button').find((b) => b.text() === 'Carregar PDF')!.trigger('click')
    await flushPromises()
  }
  await load()
  expect(openLink()!.attributes('href')).toBe('http://127.0.0.1/pdf-demonstrativo-1')
  await vi.advanceTimersByTimeAsync(50_000)
  expect(openLink()).toBeUndefined()
  await load()
  expect(openLink()!.attributes('href')).toBe('http://127.0.0.1/pdf-demonstrativo-2')
  expect(signed).toHaveBeenCalledTimes(2)
  view.unmount()
  signed.mockRestore()
  vi.useRealTimers()
})

it('foto ocultada durante a geração: a próxima tentativa usa outro id; falha de rede repete o mesmo', async () => {
  const api = await import('./api')
  const generate = vi.spyOn(api.reportStorage, 'generate')
    .mockRejectedValueOnce(new Error('Failed to fetch'))
    .mockRejectedValueOnce(new Error('Uma foto deixou de ser visível ao cliente. Gere o relatório de novo.'))
    .mockRejectedValueOnce(new Error('Failed to fetch'))
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const form = view.findAll('form').find((f) => f.text().includes('Gerar PDF'))!
  const send = async () => { await form.trigger('submit'); await flushPromises() }
  await send(); await send(); await send()
  const ids = generate.mock.calls.map(([input]) => input.reportId)
  expect(ids[1]).toBe(ids[0])
  expect(ids[2]).not.toBe(ids[1])
  view.unmount()
  generate.mockRestore()
})

it('recusa atrasada da obra anterior não troca o id da geração da obra nova', async () => {
  const api = await import('./api')
  let refuseOld: (reason: Error) => void = () => {}
  const generate = vi.spyOn(api.reportStorage, 'generate')
    .mockImplementationOnce(() => new Promise((_, reject) => { refuseOld = reject }))
    .mockRejectedValueOnce(new Error('Failed to fetch'))
    .mockRejectedValueOnce(new Error('Failed to fetch'))
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const send = async () => {
    await view.findAll('form').find((f) => f.text().includes('Gerar relatório PDF'))!.trigger('submit')
    await flushPromises()
  }
  await send()
  await view.setProps({ projectId: 'obra-nova' })
  await flushPromises()
  await send()
  refuseOld(new Error('Uma foto deixou de ser visível ao cliente. Gere o relatório de novo.'))
  await flushPromises()
  await send()
  const ids = generate.mock.calls.map(([input]) => input.reportId)
  expect(ids).toHaveLength(3)
  expect(ids[2]).toBe(ids[1])
  view.unmount()
  generate.mockRestore()
})

// US-30: "A URL não contém nome, CPF nem e-mail": o link gerado leva só o token, depois do #, sem caminho com dados.
it('US-30: o link do relatório é a origem do app + /relatorio# + o token de 64 hexadecimais, e nada mais', async () => {
  const { createReportLink } = await vi.importActual<typeof import('./api')>('./api')
  const token = 'a1'.repeat(32)
  const rpc = vi.fn(async () => ({ data: { token, expires_at: '2026-12-30T12:00:00Z', name: 'Pessoa DEMONSTRATIVA', email: 'pessoa@example.com' }, error: null }))
  const supabase = (await import('@/services/supabase')).supabase as unknown as { rpc: unknown }
  const antes = supabase.rpc
  supabase.rpc = rpc
  try {
    const url = new URL(await createReportLink('relatorio-1', 7))
    expect(url.origin).toBe(window.location.origin)
    expect(url.pathname).toBe('/relatorio')
    expect(url.search).toBe('')
    expect(url.hash).toBe(`#${token}`)
    expect(url.href).not.toMatch(/Pessoa|DEMONSTRATIVA|@|example\.com|relatorio-1/)
    expect(rpc).toHaveBeenCalledWith('create_report_link', { p_report: 'relatorio-1', p_days: 7 })
    // Token fora do formato: nenhum link sai.
    rpc.mockResolvedValueOnce({ data: { token: 'curto' }, error: null } as never)
    await expect(createReportLink('relatorio-1', 7)).rejects.toThrow('Link indisponível.')
  } finally { supabase.rpc = antes }
})

it('período fora do limite do banco: avisa antes de enviar (semanal até 7 dias, fim não pode ser futuro)', async () => {
  const api = await import('./api')
  const generate = vi.spyOn(api.reportStorage, 'generate')
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const form = view.findAll('form').find((f) => f.text().includes('Gerar PDF'))!
  const [inicio, fim] = form.findAll('input[type="date"]')
  const tentar = async (de: string, ate: string) => { await inicio!.setValue(de); await fim!.setValue(ate); await form.trigger('submit'); await flushPromises() }
  await tentar('2025-01-01', '2025-01-09')
  expect(view.get('[role="alert"]').text()).toContain('no máximo 7 dias')
  await tentar('2025-01-09', '2025-01-01')
  expect(view.get('[role="alert"]').text()).toContain('antes da inicial')
  await tentar('2999-01-01', '2999-01-02')
  expect(view.get('[role="alert"]').text()).toContain('depois de hoje')
  expect(generate).not.toHaveBeenCalled()
  generate.mockRestore()
  view.unmount()
})

it('obra arquivada: não oferece gerar PDF nem criar link, mas deixa abrir, revogar e retirar', async () => {
  projectRow.archived_at = '2026-12-01T00:00:00Z'
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const botoes = view.findAll('button').map((b) => b.text())
  expect(botoes).not.toContain('Gerar PDF')
  expect(botoes).not.toContain('Criar link')
  expect(botoes).toContain('Carregar PDF')
  expect(botoes).toContain('Revogar')
  expect(botoes).toContain('Retirar do portal')
  expect(view.text()).toContain('Obra arquivada')
  view.unmount()
})

it('a leitura da obra falha: a lista de relatórios continua e a obra vale como não arquivada', async () => {
  projectRow.fail = true
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  expect(view.find('p[role="alert"]').exists()).toBe(false)
  expect(view.findAll('article')).toHaveLength(2)
  expect(view.findAll('button').map((b) => b.text())).toContain('Gerar PDF')
  view.unmount()
})

it('criar link envia o id do relatório do cartão e a validade escolhida (2 dias)', async () => {
  createLink.mockClear()
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  // O segundo cartão é o relatório r1; o primeiro (r2) fica com a validade padrão.
  const cards = view.findAll('article')
  await cards[1]!.get('input[type="number"]').setValue(2)
  await cards[1]!.get('form').trigger('submit')
  await flushPromises()
  expect(createLink).toHaveBeenCalledTimes(1)
  expect(createLink).toHaveBeenCalledWith('r1', 2)
  view.unmount()
})
