// OFFLINE-03 (B9): "Voltar à obra" sem rede mostra o nome e os links que abrem com a cópia do aparelho.
import 'fake-indexeddb/auto'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import ProjectView from './ProjectView.vue'
import ProjectAlerts from './ProjectAlerts.vue'
import { workspaceAccess } from './access'
import { db } from '@/features/offline/db'
import SavedProjects from '@/features/offline/SavedProjects.vue'
import { OFFLINE_DB_NAME } from '@/features/offline/rawDb'

const nav = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => ({ replace: nav.replace }) }))
const supabase = vi.hoisted(() => ({}) as { from?: (table: string) => unknown })
vi.mock('@/services/supabase', () => ({ supabase }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/offline/lazy', () => ({ noteCacheLoaded: vi.fn() }))
vi.mock('./access', () => ({ workspaceAccess: vi.fn() }))

const open = (projectId?: string) => mount(ProjectView, { props: { orgId: 'org', projectId }, global: { stubs: { RouterLink: RouterLinkStub } } })
const put = (key: string, value: unknown) => db.cache.put({ key, user_id: key.split(':')[0] as string, value, saved_at: new Date().toISOString() })
const offline = new TypeError('Failed to fetch')

beforeEach(async () => { vi.resetAllMocks(); await db.delete() })

it('sem rede: nome da obra, RDO e EAP, sem formulário nem obra de outra empresa ou pessoa', async () => {
  await db.open()
  await put('user:rdo:org:p1', [{ name: 'Obra DEMONSTRATIVA' }, { staff: true }, [], null])
  await put('user:wbs-access:org:p1', { found: true, name: 'Obra DEMONSTRATIVA' })
  await put('user:wbs-tree:org:p1', {})
  await put('user:rdo:org:p2', [{ name: 'Vizinha' }, { staff: true }, [], null])
  await put('user:rdo:outra:p1', [{ name: 'Outra empresa' }, { staff: true }, [], null])
  await put('bia:rdo:org:p1', [{ name: 'Da Bia' }, { staff: true }, [], null])
  vi.mocked(workspaceAccess).mockRejectedValue(offline)
  const view = open('p1')
  await vi.waitFor(() => expect(view.text()).toContain('Obra DEMONSTRATIVA'))
  expect(view.findAllComponents(RouterLinkStub).map((l) => l.props('to')))
    .toEqual(['/org/org', '/org/org/obras/p1/rdo', '/org/org/obras/p1/eap'])
  expect(view.text()).not.toMatch(/Vizinha|Outra empresa|Da Bia/)
  expect(view.find('form').exists()).toBe(false)
})

it('recusa mostra só o erro', async () => {
  await db.open()
  await put('user:rdo:org:p1', [{ name: 'Obra DEMONSTRATIVA' }, { staff: true }, [], null])
  vi.mocked(workspaceAccess).mockRejectedValue({ code: '42501', message: 'permission denied' })
  const view = open('p1')
  await flushPromises()
  expect(view.find('[role="alert"]').exists()).toBe(true)
  expect(view.findComponent(SavedProjects).exists()).toBe(false)
})

it('sem banco local, explica e não o cria; em "Nova obra", só o erro', async () => {
  vi.mocked(workspaceAccess).mockRejectedValue(offline)
  const view = open('p1')
  await vi.waitFor(() => expect(view.text()).toContain('Esta obra não está guardada neste aparelho.'))
  expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(OFFLINE_DB_NAME)

  const fresh = open()
  await flushPromises()
  expect(fresh.find('[role="alert"]').exists()).toBe(true)
  expect(fresh.findComponent(SavedProjects).exists()).toBe(false)
})

// Banco de mentira com o que importa aqui: cada gravação muda updated_at, e o filtro por updated_at é respeitado.
function fakeProjects() {
  const server = { row: { id: 'p1', organization_id: 'org', name: 'Obra DEMONSTRATIVA', code: 'D-1', type: 'residential_new',
    contract_mode: 'lump_sum', status: 'planning', financed: false, approved_project: false, address: null, description: null,
    archived_at: null, updated_at: 'v1' } as Record<string, unknown>, version: 1 }
  supabase.from = (table) => {
    const filters: Record<string, unknown> = {}
    let patch: Record<string, unknown> | undefined
    const answer = async () => {
      if (table !== 'projects') return { data: null, error: null }
      if (patch) {
        if ('updated_at' in filters && filters.updated_at !== server.row.updated_at) return { data: null, error: null }
        server.row = { ...server.row, ...patch, updated_at: `v${++server.version}` }
      }
      return { data: { ...server.row }, error: null }
    }
    const query = {
      select: () => query, retry: () => query, single: answer, maybeSingle: answer,
      eq: (column: string, value: unknown) => { filters[column] = value; return query },
      update: (values: Record<string, unknown>) => { patch = values; return query },
    }
    return query
  }
  return server
}

async function openForm(attach = false) {
  vi.mocked(workspaceAccess).mockResolvedValue({ edit: true, staff: true, manageUsers: false })
  const view = mount(ProjectView, { props: { orgId: 'org', projectId: 'p1' }, global: { stubs: {
    RouterLink: RouterLinkStub, ProjectAlerts: true, ProjectPeople: true, ProjectDocuments: true, ProjectAcknowledgments: true } },
  attachTo: attach ? document.body : undefined })
  await flushPromises()
  const name = view.findAll('input').find((input) => input.element.value === 'Obra DEMONSTRATIVA')!
  const save = async (value: string) => {
    await name.setValue(value)
    await view.get('form').trigger('submit')
    await flushPromises()
  }
  return { view, name, save }
}

it('US-07: ao abrir a obra, a ficha passa os indicadores dela aos alertas', async () => {
  fakeProjects()
  const projects = supabase.from!
  const indicators = { organization_id: 'org', project_id: 'p1', has_active_execution_responsibility: false }
  const filters: Record<string, unknown> = {}
  supabase.from = (table) => {
    if (table !== 'project_indicators') return projects(table)
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => { filters[column] = value; return query },
      maybeSingle: async () => ({ data: indicators, error: null }),
    }
    return query
  }
  const { view } = await openForm()
  expect(filters).toEqual({ organization_id: 'org', project_id: 'p1' })
  expect(view.getComponent(ProjectAlerts).props('indicators')).toEqual(indicators)
})

it('não grava por cima do que mudou no servidor, avisa e mantém o que foi digitado', async () => {
  const server = fakeProjects()
  const { view, name, save } = await openForm()
  server.row = { ...server.row, description: 'Gravado por outra pessoa', updated_at: 'outra' }
  await save('Nome digitado')
  expect(server.row.description).toBe('Gravado por outra pessoa')
  expect(server.row.name).toBe('Obra DEMONSTRATIVA')
  expect(view.get('[role="alert"]').text()).toContain('recarregar descarta')
  expect(name.element.value).toBe('Nome digitado')
})

it('salva duas vezes seguidas', async () => {
  const server = fakeProjects()
  const { view, save } = await openForm()
  await save('Primeiro nome')
  await save('Segundo nome')
  expect(server.row.name).toBe('Segundo nome')
  expect(view.get('[role="alert"]').text()).toBe('')
  expect(view.text()).toContain('Obra salva.')
})

it('depois de salvar, o aviso entra numa região viva que já existia e o foco volta ao botão', async () => {
  fakeProjects()
  const { view, save } = await openForm(true)
  const regions = view.findAll('div[role="status"]')
  expect(regions.every((region) => region.text() === '')).toBe(true)
  const button = view.findAll('button').find((item) => item.text() === 'Salvar obra')!
  ;(button.element as HTMLButtonElement).focus()
  await save('Nome novo')
  expect(regions.some((region) => region.text() === 'Obra salva.')).toBe(true)
  expect(document.activeElement).toBe(button.element)
  view.unmount()
})

const dialog = () => document.body.querySelector<HTMLElement>('[role="alertdialog"]')
async function press(label: string) {
  ;[...dialog()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click()
  await flushPromises()
}

it('arquivar abre o diálogo de confirmação; cancelar não arquiva, confirmar arquiva, e ele avisa do que não foi salvo', async () => {
  const server = fakeProjects()
  const { view, name } = await openForm(true)
  const archive = () => view.findAll('button').find((button) => button.text() === 'Arquivar obra')!.trigger('click')

  await archive()
  await flushPromises()
  expect(dialog()?.textContent).toContain('A equipe deixa de poder lançar progresso, RDO e fotos')
  expect(dialog()?.textContent).not.toContain('será descartado')
  await press('Cancelar')
  expect(dialog()).toBeNull()
  expect(server.row.archived_at).toBeNull()

  await name.setValue('Nome digitado')
  await archive()
  await flushPromises()
  expect(dialog()?.textContent).toContain('O que foi digitado na ficha e não foi salvo será descartado.')
  await press('Cancelar')
  expect(name.element.value).toBe('Nome digitado')
  expect(server.row.archived_at).toBeNull()

  await name.setValue('Obra DEMONSTRATIVA')
  await archive()
  await flushPromises()
  await press('Arquivar obra')
  expect(server.row.archived_at).toBeTruthy()
  view.unmount()
})

it('quem não gerencia não vê os atalhos de relatórios e de avisos ao cliente', async () => {
  fakeProjects()
  const { view } = await openForm()
  const links = () => view.findAllComponents(RouterLinkStub).map((link) => link.text())
  expect(links()).toEqual(expect.arrayContaining(['Relatórios PDF', 'Avisos ao cliente']))
  view.unmount()

  vi.mocked(workspaceAccess).mockResolvedValue({ edit: false, staff: true, manageUsers: false })
  const field = mount(ProjectView, { props: { orgId: 'org', projectId: 'p1' }, global: { stubs: {
    RouterLink: RouterLinkStub, ProjectAlerts: true, ProjectPeople: true, ProjectDocuments: true, ProjectAcknowledgments: true } } })
  await flushPromises()
  const names = field.findAllComponents(RouterLinkStub).map((link) => link.text())
  expect(names).toContain('EAP e progresso')
  expect(names).not.toContain('Relatórios PDF')
  expect(names).not.toContain('Avisos ao cliente')
  field.unmount()
})

it('datas da obra fora de ordem: a tela diz qual e não grava', async () => {
  const server = fakeProjects()
  const { view } = await openForm()
  const field = (label: string) => view.findAll('label').find((item) => item.text().startsWith(label))!.get('input')
  await field('Início previsto').setValue('2026-12-10')
  await field('Fim previsto').setValue('2026-12-01')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('O fim previsto não pode ser antes do início previsto.')
  expect(server.row.planned_end ?? null).toBeNull()
  await field('Fim previsto').setValue('2026-12-20')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.find('[role="alert"]').text()).not.toContain('não pode ser antes')
  view.unmount()
})

it('bairro, cidade e UF vão dentro do endereço, sem apagar as outras chaves, e voltam ao reabrir', async () => {
  const server = fakeProjects()
  server.row.address = { text: 'Rua DEMONSTRATIVA, 10', cep: '80000-000' }
  const { view } = await openForm()
  const field = (label: string) => view.findAll('label').find((item) => item.text().startsWith(label))!
  await field('Bairro').get('input').setValue('Centro')
  await field('Cidade').get('input').setValue('Curitiba')
  await field('UF').get('select').setValue('PR')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(server.row.address).toEqual({ text: 'Rua DEMONSTRATIVA, 10', cep: '80000-000', neighborhood: 'Centro', city: 'Curitiba', state: 'PR' })
  // Não são colunas da tabela: não vão no corpo da gravação.
  expect(server.row).not.toHaveProperty('neighborhood')
  expect(server.row).not.toHaveProperty('city')
  expect((field('Bairro').get('input').element as HTMLInputElement).value).toBe('Centro')
  expect((field('UF').get('select').element as HTMLSelectElement).value).toBe('PR')
  view.unmount()
})

it('sair durante a criação da obra: a resposta que chega depois não leva a pessoa de volta', async () => {
  vi.mocked(workspaceAccess).mockResolvedValue({ edit: true, staff: true, manageUsers: false })
  let answer!: (value: unknown) => void
  const query: Record<string, unknown> = {}
  for (const method of ['insert', 'select', 'retry', 'eq']) query[method] = () => query
  query.single = () => new Promise((resolve) => { answer = resolve })
  supabase.from = () => query
  const view = mount(ProjectView, { props: { orgId: 'org' }, global: { stubs: {
    RouterLink: RouterLinkStub, ProjectAlerts: true, ProjectPeople: true, ProjectDocuments: true, ProjectAcknowledgments: true } } })
  await flushPromises()
  await view.get('form').trigger('submit')
  view.unmount()
  answer({ data: { id: 'nova' }, error: null })
  await flushPromises()
  expect(nav.replace).not.toHaveBeenCalled()
})
