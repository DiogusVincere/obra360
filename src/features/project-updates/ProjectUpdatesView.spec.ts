import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ProjectUpdatesView from './ProjectUpdatesView.vue'
import { toLocalInput } from './rules'

type Call = [string, unknown[]]
type Result = { data: unknown; error: unknown }
type Query = { table: string; calls: Call[] }

// Construtor de consulta falso: grava a cadeia (.select().eq()…) e responde pelo `respond` do teste ao ser aguardado.
const queries: Query[] = []
let respond: (query: Query) => Result | Promise<Result>
function from(table: string) {
  const query: Query = { table, calls: [] }
  queries.push(query)
  const builder: object = new Proxy({}, {
    get(_, prop: string) {
      if (prop === 'then') {
        return (ok: (value: Result) => unknown, fail: (reason: unknown) => unknown) =>
          Promise.resolve().then(() => respond(query)).then(ok, fail)
      }
      return (...args: unknown[]) => { query.calls.push([prop, args]); return builder }
    },
  })
  return builder
}
vi.mock('@/services/supabase', () => ({ supabase: { from: (table: string) => from(table) } }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: true }) }))

const has = (query: Query, method: string, ...args: unknown[]) =>
  query.calls.some(([m, a]) => m === method && JSON.stringify(a) === JSON.stringify(args))
const future = '2030-01-15T12:30:00.000Z'
const row = (id: string, title: string, published_at: string | null, extra: object = {}) => ({
  id, title, body: `Texto ${title}`, type: 'progress', wbs_node_id: null, published_at, archived_at: null,
  organization_id: 'org', project_id: 'obra', created_at: '2026-12-01T10:00:00Z', ...extra,
})
let rows: unknown[]
const node = (id: string, name: string, parent_id: string | null, position: number, kind = 'service') => ({
  id, name, parent_id, position, kind, weight: 1, active: true, visible_to_client: id !== 'srv',
})
let nodes: unknown[]
let photos: { visible_to_client: boolean }[]
vi.mock('@/features/photos/api', () => ({ listServicePhotos: async () => photos }))
let saveResult: Result
let view: VueWrapper

function defaultRespond(query: Query): Result {
  if (query.table === 'projects') return { data: { name: 'Obra DEMONSTRATIVA', archived_at: null, status: 'in_progress' }, error: null }
  if (query.table === 'wbs_nodes') {
    return { data: nodes, error: null }
  }
  if (query.calls.some(([m]) => m === 'update' || m === 'insert')) return saveResult
  return { data: rows, error: null }
}

beforeEach(() => {
  queries.length = 0
  rows = [row('rascunho', 'Rascunho DEMONSTRATIVO', null), row('agendado', 'Agendado DEMONSTRATIVO', future),
    row('publicado', 'Publicado DEMONSTRATIVO', '2026-12-01T10:00:00Z', { wbs_node_id: 'srv' })]
  saveResult = { data: [{ id: 'ok' }], error: null }
  nodes = [{ ...node('srv', 'Serviço DEMONSTRATIVO', null, 0), visible_to_client: false }]
  photos = []
  respond = defaultRespond
})
afterEach(() => {
  view?.unmount()
  vi.restoreAllMocks()
})

async function open(projectId = 'obra') {
  view = mount(ProjectUpdatesView, { props: { orgId: 'org', projectId }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  return view
}

it('carrega só serviços ativos da obra e marca o serviço oculto na lista', async () => {
  await open()
  const nodes = queries.find((q) => q.table === 'wbs_nodes')!
  expect(has(nodes, 'eq', 'active', true)
    && has(nodes, 'eq', 'project_id', 'obra') && has(nodes, 'eq', 'organization_id', 'org')).toBe(true)
  expect(view.text()).toContain('Serviço DEMONSTRATIVO (oculto do cliente)')
})

it('editar um agendado volta com o modo e a data preenchidos', async () => {
  await open()
  await view.get('[aria-label="Editar aviso Agendado DEMONSTRATIVO"]').trigger('click')
  expect((view.get('input[value="schedule"]').element as HTMLInputElement).checked).toBe(true)
  expect((view.get('input[type="datetime-local"]').element as HTMLInputElement).value).toBe(toLocalInput(future))
  expect((view.get('input[maxlength="240"]').element as HTMLInputElement).value).toBe('Agendado DEMONSTRATIVO')
})

it('update sem linhas afetadas (RLS) mostra erro em vez de sucesso', async () => {
  saveResult = { data: [], error: null }
  await open()
  await view.get('[aria-label="Editar aviso Rascunho DEMONSTRATIVO"]').trigger('click')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('Não foi possível gravar')
  expect(view.find('.notice').exists()).toBe(false)
  const update = queries.find((q) => q.calls.some(([m]) => m === 'update'))!
  expect(has(update, 'eq', 'id', 'rascunho') && has(update, 'select', 'id, published_at')).toBe(true)
})

it('rascunho e agendado podem ser editados e arquivados; publicado só arquivado', async () => {
  await open()
  for (const title of ['Rascunho DEMONSTRATIVO', 'Agendado DEMONSTRATIVO']) {
    expect(view.find(`[aria-label="Editar aviso ${title}"]`).exists()).toBe(true)
    expect(view.find(`[aria-label="Arquivar aviso ${title}"]`).exists()).toBe(true)
  }
  expect(view.find('[aria-label="Editar aviso Publicado DEMONSTRATIVO"]').exists()).toBe(false)
  expect(view.find('[aria-label="Arquivar aviso Publicado DEMONSTRATIVO"]').exists()).toBe(true)
})

it('alerta dado pessoal e pede confirmação antes de publicar', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await open()
  await view.get('input[maxlength="240"]').setValue('Pagamento DEMONSTRATIVO')
  await view.get('textarea').setValue('Contato do fornecedor: (11) 98765-4321, CPF 123.456.789-00')
  expect(view.text()).toContain('O texto parece conter CPF, telefone')
  await view.get('input[value="now"]').setValue(true)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(confirm.mock.calls[0]![0]).toContain('CPF, telefone')
  expect(queries.some((q) => q.calls.some(([m]) => m === 'insert'))).toBe(false)
})

it('rascunho com dado pessoal não pede confirmação', async () => {
  const confirm = vi.spyOn(window, 'confirm')
  await open()
  await view.get('input[maxlength="240"]').setValue('Rascunho com contato DEMONSTRATIVO')
  await view.get('textarea').setValue('E-mail obra@demonstrativo.example')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(confirm).not.toHaveBeenCalled()
  expect(queries.some((q) => q.calls.some(([m]) => m === 'insert'))).toBe(true)
})

it('mostra a ressalva só nos tipos Etapa validada e Obra entregue', async () => {
  await open()
  const notice = 'Aviso informativo; não substitui laudo, ART/RRT/TRT nem aceite formal.'
  expect(view.text()).not.toContain(notice)
  for (const type of ['validation', 'delivery']) {
    await view.get('select').setValue(type)
    expect(view.text()).toContain(notice)
  }
  await view.get('select').setValue('issue')
  expect(view.text()).not.toContain(notice)
})

it('aviso Etapa validada lembra de registrar e publicar a fotografia, sem bloquear', async () => {
  await open()
  expect(view.find('[data-testid="lembrete-fotografia"]').exists()).toBe(false)
  await view.get('select').setValue('validation')
  expect(view.get('[data-testid="lembrete-fotografia"]').text()).toContain('Registrar e publicar a fotografia')
  await view.get('select').setValue('progress')
  expect(view.find('[data-testid="lembrete-fotografia"]').exists()).toBe(false)
})

it('trocar de obra descarta a resposta antiga', async () => {
  let releaseOld!: () => void
  respond = (query) => {
    const old = query.table === 'projects' && has(query, 'eq', 'id', 'obra-antiga')
    const result = query.table === 'projects'
      ? { data: { name: old ? 'Obra antiga DEMONSTRATIVA' : 'Obra nova DEMONSTRATIVA', archived_at: null, status: 'in_progress' }, error: null }
      : defaultRespond(query)
    return old ? new Promise<Result>((resolve) => { releaseOld = () => resolve(result) }) : result
  }
  view = mount(ProjectUpdatesView, { props: { orgId: 'org', projectId: 'obra-antiga' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  await view.setProps({ projectId: 'obra-nova' })
  await flushPromises()
  releaseOld()
  await flushPromises()
  expect(view.text()).toContain('Obra nova DEMONSTRATIVA')
  expect(view.text()).not.toContain('Obra antiga DEMONSTRATIVA')
  expect(queries.filter((q) => q.table === 'wbs_nodes').every((q) => has(q, 'eq', 'project_id', 'obra-nova'))).toBe(true)
})

it('lista os serviços na ordem da EAP (grupos incluídos)', async () => {
  nodes = [node('s3', 'Terceiro', 'g2', 0), node('s1', 'Primeiro', 'g1', 0), node('g2', 'Grupo 2', null, 1, 'group'),
    node('g1', 'Grupo 1', null, 0, 'group'), node('s2', 'Segundo', 'g1', 1)]
  view = mount(ProjectUpdatesView, { props: { orgId: 'org', projectId: 'obra' } })
  await flushPromises()
  const names = view.findAll('select')[1]!.findAll('option').map((o) => o.text())
  expect(names).toEqual(['Nenhum', 'Primeiro', 'Segundo', 'Terceiro'])
})

it('lembra de publicar foto quando o aviso de etapa validada não tem foto visível ao cliente', async () => {
  rows = [row('v', 'Validado DEMONSTRATIVO', '2026-12-01T10:00:00Z', { type: 'validation', wbs_node_id: 'srv' })]
  view = mount(ProjectUpdatesView, { props: { orgId: 'org', projectId: 'obra' } })
  await flushPromises()
  expect(view.text()).toContain('Este serviço ainda não tem foto publicada ao cliente')
  photos = [{ visible_to_client: true }]
  view.unmount()
  view = mount(ProjectUpdatesView, { props: { orgId: 'org', projectId: 'obra' } })
  await flushPromises()
  expect(view.text()).not.toContain('ainda não tem foto')
})
