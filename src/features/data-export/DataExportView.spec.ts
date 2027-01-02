import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import DataExportView from './DataExportView.vue'
import { exportLinks, listExports, requestExport, type DataExport } from './api'
import { myPermissions } from '@/features/organizations/api'

vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/organizations/api', () => ({ myPermissions: vi.fn() }))
vi.mock('./api', () => ({ listExports: vi.fn(), requestExport: vi.fn(), exportLinks: vi.fn() }))

const future = new Date(Date.now() + 3_600_000).toISOString()
// Linha em andamento recente: com mais de 10-15 min a tela a trata como abandonada.
const recent = new Date().toISOString()

const row = (id: string, status: DataExport['status'], extra: Partial<DataExport> = {}): DataExport => ({
  id, status, created_at: recent, updated_at: recent, started_at: null, finished_at: null, expires_at: null,
  error_message: null, missing_files: 0, parts: [], ...extra,
})
const limit = Object.assign(new Error('Limite de 3 exportações em 24 horas atingido. Tente mais tarde.'), { code: 'P0429' })
let view: VueWrapper

beforeEach(() => {
  vi.mocked(myPermissions).mockResolvedValue({ memberId: 'm', role: 'admin', canManageUsers: true })
  vi.mocked(listExports).mockResolvedValue([])
})
afterEach(() => {
  view?.unmount()
  vi.clearAllMocks()
  vi.useRealTimers()
})

async function open() {
  view = mount(DataExportView, { props: { orgId: 'org' } })
  await flushPromises()
  return view
}
const button = (text: string) => view.findAll('button').find((b) => b.text().includes(text))

it('só o admin vê a exportação; os demais não chegam a consultar', async () => {
  vi.mocked(myPermissions).mockResolvedValue({ memberId: 'm', role: 'engineer', canManageUsers: true })
  await open()
  expect(view.get('[role="alert"] p.warning').text()).toContain('Só o administrador da empresa pode exportar os dados.')
  expect(button('Solicitar exportação')).toBeUndefined()
  expect(listExports).not.toHaveBeenCalled()
})

it('admin solicita, vê a confirmação e o pedido na fila com o botão bloqueado', async () => {
  vi.useFakeTimers()
  vi.mocked(requestExport).mockResolvedValue('nova')
  await open()
  expect(view.text()).toContain('Nenhuma exportação solicitada ainda.')
  vi.mocked(listExports).mockResolvedValue([row('nova', 'requested')])
  await button('Solicitar exportação')!.trigger('click')
  await flushPromises()
  expect(requestExport).toHaveBeenCalledWith('org')
  expect(view.get('#export-notice').text()).toContain('Exportação solicitada')
  expect(view.text()).toContain('Na fila')
  expect(button('Exportação em andamento')!.attributes('disabled')).toBeDefined()

  // Enquanto há exportação em andamento, a tela consulta de novo a cada 5 s e para quando termina.
  vi.mocked(listExports).mockResolvedValue([row('nova', 'ready', { expires_at: future })])
  await vi.advanceTimersByTimeAsync(5000)
  expect(view.text()).toContain('Pronta para baixar')
  const calls = vi.mocked(listExports).mock.calls.length
  await vi.advanceTimersByTimeAsync(15_000)
  expect(vi.mocked(listExports).mock.calls.length).toBe(calls)
})

it('mostra o erro de cota vindo do servidor', async () => {
  vi.mocked(requestExport).mockRejectedValueOnce(limit)
  await open()
  await button('Solicitar exportação')!.trigger('click')
  await flushPromises()
  expect(view.get('#export-error').text()).toBe('Limite de 3 exportações em 24 horas atingido. Tente mais tarde.')
})

it('links valem até o fim da exportação quando ela vence antes dos 2 minutos, no horário de Brasília', async () => {
  const expiresAt = new Date(Date.now() + 10_000).toISOString()
  vi.mocked(listExports).mockResolvedValue([row('pronta', 'ready', { expires_at: expiresAt })])
  vi.mocked(exportLinks).mockResolvedValue([{ n: 1, bytes: 2048, sha256: 'a'.repeat(64), url: 'https://exemplo.supabase.co/storage/v1/object/sign/org-exports/p1' }])
  await open()
  await view.get('[aria-label^="Gerar links da exportação"]').trigger('click')
  await flushPromises()
  const clock = new Date(expiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
  expect(view.text()).toContain(`Válido até ${clock}.`)
})

it('exportação pronta gera links das partes com tamanho e SHA-256', async () => {
  vi.mocked(listExports).mockResolvedValue([row('pronta', 'ready', { expires_at: future })])
  vi.mocked(exportLinks).mockResolvedValue([
    { n: 1, bytes: 2048, sha256: 'a'.repeat(64), url: 'https://exemplo.supabase.co/storage/v1/object/sign/org-exports/p1' },
    { n: 2, bytes: 40 * 1024 * 1024, sha256: 'b'.repeat(64), url: 'https://exemplo.supabase.co/storage/v1/object/sign/org-exports/p2' },
  ])
  await open()
  await view.get('[aria-label^="Gerar links da exportação"]').trigger('click')
  await flushPromises()
  expect(exportLinks).toHaveBeenCalledWith('pronta')
  const links = view.findAll('a')
  expect(links.map((a) => a.text())).toEqual(['Baixar parte 1 de 2 (ZIP, 2 KB)', 'Baixar parte 2 de 2 (ZIP, 40 MB)'])
  expect(links[1]!.attributes('href')).toContain('/org-exports/p2')
  expect(links[0]!.attributes('aria-label')).toMatch(/^Baixar parte 1 de 2 \(ZIP, 2 KB\), exportação de /)
  expect(links[0]!.attributes('target')).toBe('_blank')
  expect(links[0]!.attributes('rel')).toContain('noopener')
  expect(view.find('details').text()).toContain('Detalhes técnicos')
  expect(view.text()).toContain(`SHA-256 ${'a'.repeat(64)}`)
  expect(view.text()).toMatch(/Válido até \d{2}:\d{2}/)
  expect(view.text()).toContain('Atenção: O arquivo contém dados pessoais de clientes e equipe')
  expect(button('Gerar links de novo')).toBeDefined()
})

it('avisa quando a exportação pronta ficou sem algum arquivo, e só nela', async () => {
  vi.mocked(listExports).mockResolvedValue([row('completa', 'ready', { expires_at: future }),
    row('faltando', 'ready', { expires_at: future, missing_files: 2 }), row('antiga', 'expired', { missing_files: 1 })])
  await open()
  const warnings = view.findAll('.exports > li').map((li) => li.find('p.warning').exists())
  expect(warnings).toEqual([false, true, false])
  expect(view.get('.exports p.warning').text()).toContain('2 arquivos registrados não foram encontrados')
})

it('trocar de empresa descarta linhas e links da anterior', async () => {
  vi.mocked(listExports).mockResolvedValue([row('pronta', 'ready', { expires_at: future })])
  vi.mocked(exportLinks).mockResolvedValue([
    { n: 1, bytes: 2048, sha256: 'a'.repeat(64), url: 'https://exemplo.supabase.co/storage/v1/object/sign/org-exports/p1' },
  ])
  await open()
  await view.get('[aria-label^="Gerar links da exportação"]').trigger('click')
  await flushPromises()
  vi.mocked(listExports).mockResolvedValue([])
  await view.setProps({ orgId: 'outra' })
  await flushPromises()
  expect(listExports).toHaveBeenLastCalledWith('outra')
  expect(view.findAll('a')).toHaveLength(0)
  expect(view.text()).toContain('Nenhuma exportação solicitada ainda.')
})

it('links vencem em 2 minutos: somem os anexos e aparece "Gerar novos links"', async () => {
  vi.useFakeTimers()
  vi.mocked(listExports).mockResolvedValue([row('pronta', 'ready', { expires_at: future })])
  vi.mocked(exportLinks).mockResolvedValue([{ n: 1, bytes: 2048, sha256: 'a'.repeat(64), url: 'https://exemplo.supabase.co/storage/v1/object/sign/org-exports/p1' }])
  await open()
  await view.get('[aria-label^="Gerar links da exportação"]').trigger('click')
  await flushPromises()
  expect(view.findAll('a')).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(121_000)
  expect(view.findAll('a')).toHaveLength(0)
  expect(view.text()).toContain('link vencido')
  expect(button('Gerar novos links')).toBeDefined()
})

it('arquivo vencido pelo relógio muda o estado sem novo polling', async () => {
  vi.useFakeTimers()
  vi.mocked(listExports).mockResolvedValue([row('pronta', 'ready', { expires_at: new Date(Date.now() + 3000).toISOString() })])
  await open()
  expect(view.text()).toContain('Pronta para baixar')
  await vi.advanceTimersByTimeAsync(4000)
  expect(view.text()).toContain('Arquivo vencido (gere uma nova exportação)')
})

it('falha ao carregar permissões mostra erro de rede e "Tentar de novo", sem falso acesso negado', async () => {
  vi.mocked(myPermissions).mockRejectedValueOnce(new Error('rede'))
  await open()
  expect(view.text()).toContain('Não foi possível carregar a página')
  expect(view.text()).not.toContain('Só o administrador')
  await button('Tentar de novo')!.trigger('click')
  await flushPromises()
  expect(view.text()).toContain('Solicitar exportação')
})

it('falha do polling mostra aviso discreto e "Atualizar agora" recarrega', async () => {
  vi.mocked(listExports).mockResolvedValue([row('a', 'running')])
  await open()
  vi.mocked(listExports).mockRejectedValueOnce(new Error('rede'))
  await button('Atualizar agora')!.trigger('click')
  await flushPromises()
  expect(view.text()).toContain('Não foi possível atualizar; tentando de novo')
  vi.mocked(listExports).mockResolvedValue([row('a', 'ready', { expires_at: future })])
  await button('Atualizar agora')!.trigger('click')
  await flushPromises()
  expect(view.text()).not.toContain('tentando de novo')
  expect(view.text()).toContain('Pronta para baixar')
})

it('estrutura: h2, limite de 10 itens e aviso de 10 gerações por hora antes do erro', async () => {
  await open()
  expect(view.findAll('h2').map((h) => h.text())).toEqual(['Solicitar exportação', 'Histórico de exportações'])
  expect(view.text()).toContain('Mostramos as 10 últimas exportações')
  expect(view.text()).toContain('até 10 vezes por hora')
  expect(view.text()).toContain('Baixe uma cópia completa dos dados e arquivos da empresa')
})

it('vencida e com falha não oferecem links; a falha mostra o motivo', async () => {
  vi.mocked(listExports).mockResolvedValue([
    row('vencida', 'ready', { expires_at: '2026-01-01T00:00:00Z' }),
    row('falhou', 'failed', { error_message: 'lease expired: bucket org-exports timeout' }),
  ])
  await open()
  expect(view.text()).toContain('Arquivo vencido (gere uma nova exportação)')
  expect(view.text()).toContain('Solicite uma nova exportação em alguns minutos')
  expect(view.text()).not.toContain('lease expired')
  expect(view.find('[aria-label^="Gerar links da exportação"]').exists()).toBe(false)
  expect(button('Solicitar exportação')!.attributes('disabled')).toBeUndefined()
})

it('pedido aceito com a primeira leitura falhando: o acompanhamento começa mesmo assim e mostra o pedido depois', async () => {
  vi.useFakeTimers()
  vi.mocked(requestExport).mockResolvedValue('nova')
  await open()
  vi.mocked(listExports).mockRejectedValueOnce(new Error('Failed to fetch'))
  await button('Solicitar exportação')!.trigger('click')
  await flushPromises()
  expect(view.get('#export-notice').text()).toContain('Exportação solicitada')
  expect(view.find('#export-error').text()).toBe('')
  vi.mocked(listExports).mockResolvedValue([row('nova', 'running')])
  await vi.advanceTimersByTimeAsync(5000)
  expect(view.text()).toContain('Em preparo')
})

it('regiões de aviso e erro existem antes da mensagem, para o leitor de tela anunciar a mudança', async () => {
  await open()
  expect(view.find('#export-error[role="alert"]').text()).toBe('')
  expect(view.find('#export-notice[role="status"]').text()).toBe('')
  expect(view.findAll('[role="status"]').length).toBeGreaterThanOrEqual(3)
})

it('sair da tela durante o pedido: a resposta que chega depois não deixa acompanhamento rodando', async () => {
  vi.useFakeTimers()
  let accept!: (id: string) => void
  vi.mocked(requestExport).mockReturnValue(new Promise((resolve) => { accept = resolve }))
  await open()
  await button('Solicitar exportação')!.trigger('click')
  view.unmount()
  view = undefined!
  vi.mocked(listExports).mockClear()
  vi.mocked(listExports).mockResolvedValue([row('nova', 'running')])
  accept('nova')
  await flushPromises()
  await vi.advanceTimersByTimeAsync(20_000)
  expect(listExports).not.toHaveBeenCalled()
})

it('cada exportação tem o próprio "Detalhes técnicos", distinto pela data para o leitor de tela', async () => {
  vi.mocked(listExports).mockResolvedValue([
    row('a', 'ready', { expires_at: future, created_at: '2026-12-10T12:00:00Z' }),
    row('b', 'ready', { expires_at: future, created_at: '2026-12-11T12:00:00Z' }),
  ])
  vi.mocked(exportLinks).mockResolvedValue([{ n: 1, bytes: 10, sha256: 'a'.repeat(64), url: 'https://exemplo.supabase.co/p1' }])
  await open()
  for (const b of view.findAll('[aria-label^="Gerar links da exportação"]')) { await b.trigger('click'); await flushPromises() }
  const names = view.findAll('li summary').map((s) => s.text())
  expect(names).toHaveLength(2)
  expect(new Set(names).size).toBe(2)
  expect(names.every((n) => n.startsWith('Detalhes técnicos da exportação de '))).toBe(true)
})

it('preparo abandonado (sem sinal há mais de 15 min): mostra a falha e libera "Solicitar exportação"', async () => {
  const old = new Date(Date.now() - 16 * 60_000).toISOString()
  vi.mocked(listExports).mockResolvedValue([row('presa', 'running', { created_at: old, updated_at: old })])
  await open()
  expect(view.text()).toContain('O preparo foi interrompido antes de terminar. Solicite uma nova exportação.')
  expect(button('Solicitar exportação')!.attributes('disabled')).toBeUndefined()
})
