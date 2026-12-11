import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import DataExportView from './DataExportView.vue'
import { exportLinks, listExports, requestExport, type DataExport } from './api'
import { myPermissions } from '@/features/organizations/api'

vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/organizations/api', () => ({ myPermissions: vi.fn() }))
vi.mock('./api', () => ({ listExports: vi.fn(), requestExport: vi.fn(), exportLinks: vi.fn() }))

const future = new Date(Date.now() + 3_600_000).toISOString()
const row = (id: string, status: DataExport['status'], extra: Partial<DataExport> = {}): DataExport => ({
  id, status, created_at: '2026-12-10T12:00:00Z', started_at: null, finished_at: null, expires_at: null,
  error_message: null, parts: [], ...extra,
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
  expect(view.get('[role="alert"]').text()).toContain('Só o administrador da empresa pode exportar os dados.')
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
  expect(view.get('[role="status"]').text()).toContain('Exportação solicitada')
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
  expect(view.get('[role="alert"]').text()).toBe('Limite de 3 exportações em 24 horas atingido. Tente mais tarde.')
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
  expect(links.map((a) => a.text())).toEqual(['Baixar parte 1 (2 KB)', 'Baixar parte 2 (40 MB)'])
  expect(links[1]!.attributes('href')).toContain('/org-exports/p2')
  expect(view.text()).toContain(`SHA-256 ${'a'.repeat(64)}`)
  expect(view.text()).toContain('Links válidos por 10 minutos')
  expect(button('Gerar links de novo')).toBeDefined()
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

it('vencida e com falha não oferecem links; a falha mostra o motivo', async () => {
  vi.mocked(listExports).mockResolvedValue([
    row('vencida', 'ready', { expires_at: '2026-01-01T00:00:00Z' }),
    row('falhou', 'failed', { error_message: 'Não foi possível gerar a exportação. Solicite novamente.' }),
  ])
  await open()
  expect(view.text()).toContain('Link vencido')
  expect(view.text()).toContain('Não foi possível gerar a exportação. Solicite novamente.')
  expect(view.find('[aria-label^="Gerar links da exportação"]').exists()).toBe(false)
  expect(button('Solicitar exportação')!.attributes('disabled')).toBeUndefined()
})
