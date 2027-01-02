import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import ReportsView from './ReportsView.vue'

const flags = vi.hoisted(() => ({ failList: false, calls: [] as string[], finish: () => {} }))
const report = { id: 'r1', kind: 'progress_weekly', period_start: '2026-12-01', period_end: '2026-12-07', generated_at: '2026-12-08T12:00:00Z',
  publish_to_client: true, withdrawn_at: null }
const link = { id: 'l1', report_snapshot_id: 'r1', expires_at: '2999-12-20T12:00:00Z', revoked_at: null, access_count: 0 }

vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'eng' } }) }))
vi.mock('@/services/supabase', () => {
  const row = (data: object): object => new Proxy({}, { get: (_, prop) => prop === 'maybeSingle' ? async () => ({ data, error: null })
    : prop === 'then' ? undefined : () => row(data) })
  return { supabase: { from: (table: string) => row(table === 'projects' ? { archived_at: null, status: 'in_progress' } : { role: 'engineer', status: 'active' }) } }
})
vi.mock('./api', async (original) => ({
  ...await original<typeof import('./api')>(),
  listReports: async () => { if (flags.failList) throw new Error('Falha DEMONSTRATIVA'); return [report] },
  listReportLinks: async () => [link],
  createReportLink: async () => { flags.calls.push('share'); return 'http://127.0.0.1/r#token-demonstrativo' },
  revokeReportLink: async () => { flags.calls.push('revoke') },
  withdrawReport: async () => { flags.calls.push('withdraw') },
  reportStorage: {
    generate: () => new Promise((resolve) => { flags.calls.push('generate'); flags.finish = () => resolve({ id: 'r2', sha256: 'a'.repeat(64) }) }),
    signedUrl: async () => 'http://127.0.0.1:54321/pdf-demonstrativo',
  },
}))

beforeEach(() => { flags.failList = false; flags.calls = []; vi.stubGlobal('confirm', () => true) })

// A operação gravou; só a releitura da lista falhou: a tela diz que foi feito, e não que a operação falhou.
async function run(label: string, done: string, call: string) {
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  flags.failList = true
  const button = view.findAll('button').find((b) => b.text() === label)!
  // "Criar link" é o envio de um formulário; os outros são cliques.
  if (label === 'Criar link') await button.element.closest('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
  else await button.trigger('click')
  await flushPromises()
  expect(flags.calls).toEqual([call])
  expect(view.find('p[role="alert"]').exists()).toBe(false)
  expect(view.get('p[role="status"]').text()).toContain(done)
  expect(view.get('p[role="status"]').text()).toContain('A lista não foi atualizada; recarregue a página antes de repetir.')
  view.unmount()
}

it('retirar do portal: a releitura falha e a tela diz que o relatório foi retirado', () => run('Retirar do portal', 'Relatório retirado do portal.', 'withdraw'))
it('revogar link: a releitura falha e a tela diz que o link foi revogado', () => run('Revogar', 'Link revogado.', 'revoke'))
it('criar link: a releitura falha e a tela diz que o link foi criado, e o endereço continua visível', async () => {
  await run('Criar link', 'Link criado.', 'share')
})

it('gerar PDF: avisa a espera e, se a releitura falhar, diz que o relatório foi gerado, sem erro', async () => {
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const form = view.findAll('form').find((f) => f.text().includes('Gerar PDF'))!
  const [inicio, fim] = form.findAll('input[type="date"]')
  await inicio!.setValue('2025-01-01')
  await fim!.setValue('2025-01-07')
  await form.trigger('submit')
  await flushPromises()
  expect(form.get('button[type="submit"]').text()).toBe('Gerando o PDF… pode levar até 1 minuto')
  flags.failList = true
  flags.finish()
  await flushPromises()
  expect(flags.calls).toEqual(['generate'])
  expect(view.find('p[role="alert"]').exists()).toBe(false)
  expect(view.get('p[role="status"]').text()).toContain('Relatório gerado.')
  expect(form.get('button[type="submit"]').text()).toBe('Gerar PDF')
  view.unmount()
})

it('período recusado limpa o aviso anterior: "Link criado." não fica ao lado do erro', async () => {
  const view = mount(ReportsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  const share = view.findAll('button').find((b) => b.text() === 'Criar link')!
  share.element.closest('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
  await flushPromises()
  expect(view.get('p[role="status"]').text()).toBe('Link criado.')
  const form = view.findAll('form').find((f) => f.text().includes('Gerar PDF'))!
  const [inicio, fim] = form.findAll('input[type="date"]')
  await inicio!.setValue('2025-01-09')
  await fim!.setValue('2025-01-01')
  await form.trigger('submit')
  await flushPromises()
  expect(view.get('p[role="alert"]').text()).toContain('antes da inicial')
  expect(view.find('p[role="status"]').exists()).toBe(false)
  view.unmount()
})
