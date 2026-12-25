import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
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
const serverNow = Date.parse('2026-12-10T12:00:00Z')
const row = (id: string, title: string, published_at: string | null, extra: object = {}) => ({
  id, title, body: `Texto ${title}`, type: 'progress', wbs_node_id: null,
  published_at, archived_at: null as string | null,
  organization_id: 'org', project_id: 'obra', created_at: '2026-12-01T10:00:00Z', ...extra,
})
let rows: ReturnType<typeof row>[]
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
  const id = query.calls.find(([method, args]) => method === 'eq' && args[0] === 'id')?.[1][1]
  const publishedOnly = has(query, 'lte', 'published_at', 'now')
  const matching = rows.filter((r) => (!id || r.id === id) && (!publishedOnly
    || (r.archived_at === null && r.published_at !== null && Date.parse(r.published_at) <= serverNow)))
  return { data: has(query, 'maybeSingle') ? matching[0] ?? null : matching, error: null }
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
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

async function open(projectId = 'obra') {
  view = mount(ProjectUpdatesView, { attachTo: document.body, props: { orgId: 'org', projectId }, global: { stubs: { RouterLink: true } } })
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

it('aviso digitado conta como não salvo até salvar; falha ao salvar mantém', async () => {
  await open()
  expect(hasUnsavedEdits()).toBe(false)
  await view.get('[aria-label="Editar aviso Rascunho DEMONSTRATIVO"]').trigger('click')
  expect(hasUnsavedEdits()).toBe(false)
  await view.get('textarea').setValue('Texto novo DEMONSTRATIVO')
  expect(hasUnsavedEdits()).toBe(true)
  saveResult = { data: [], error: null }
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(true)
  saveResult = { data: [{ id: 'ok' }], error: null }
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(false)
})

it('update sem linhas afetadas (RLS) mostra erro em vez de sucesso', async () => {
  saveResult = { data: [], error: null }
  await open()
  await view.get('[aria-label="Editar aviso Rascunho DEMONSTRATIVO"]').trigger('click')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('Não foi possível salvar')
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

const dialogText = () => document.body.querySelector('[role="alertdialog"]')?.textContent ?? ''
const dialogButton = (label: string) => [...document.body.querySelectorAll('[role="alertdialog"] button')]
  .find((b) => b.textContent?.trim() === label) as HTMLButtonElement
async function fillPersonal() {
  await view.get('input[maxlength="240"]').setValue('Pagamento DEMONSTRATIVO')
  await view.get('textarea').setValue('Contato do fornecedor: (11) 98765-4321, CPF 123.456.789-00')
}

type InsertedNotice = Pick<ReturnType<typeof row>, 'id' | 'title' | 'body' | 'published_at'>
const insertedNotice = (query: Query) => query.calls.find(([method]) => method === 'insert')?.[1][0] as
  InsertedNotice | undefined

it.each([true, false])('com relógio adiantado, confirma apenas a publicação visível (%s)', async (visible) => {
  const deviceNow = serverNow + 10 * 60_000
  vi.spyOn(Date, 'now').mockReturnValue(deviceNow)
  rows.push(row('futuro', 'Futuro DEMONSTRATIVO', new Date(serverNow + 5 * 60_000).toISOString()))
  respond = (query) => {
    const sent = insertedNotice(query)
    if (!sent) return defaultRespond(query)
    const timestamp = visible && sent.published_at === 'now' ? serverNow : deviceNow
    const saved = row(sent.id, sent.title, new Date(timestamp).toISOString())
    rows.push(saved)
    return { data: [saved], error: null }
  }
  await open()
  const scheduled = view.findAll('li').find((item) => item.text().includes('Futuro DEMONSTRATIVO'))!
  expect(scheduled.get('.tag').text()).toBe('Agendado')
  await view.get('input[maxlength="240"]').setValue('Aviso DEMONSTRATIVO')
  await view.get('textarea').setValue('Texto DEMONSTRATIVO')
  await view.get('input[value="now"]').setValue(true)
  await view.get('form').trigger('submit')
  await flushPromises()
  dialogButton('Publicar agora').click()
  await flushPromises()
  expect(queries.map(insertedNotice).find(Boolean)?.published_at).toBe('now')
  if (visible) expect(view.get('.notice').text()).toContain('Aviso publicado no portal.')
  else {
    expect(view.find('.notice').exists()).toBe(false)
    expect(view.get('[role="alert"]').text()).toContain('não pôde ser confirmada')
  }
})

it('recusa publicar um rascunho arquivado em outra aba e mantém o texto', async () => {
  await open()
  await view.get('[aria-label="Editar aviso Rascunho DEMONSTRATIVO"]').trigger('click')
  await view.get('textarea').setValue('Texto digitado DEMONSTRATIVO')
  await view.get('input[value="now"]').setValue(true)
  await view.get('form').trigger('submit')
  await flushPromises()
  rows[0]!.archived_at = new Date(serverNow).toISOString()
  respond = (query) => query.calls.some(([method]) => method === 'update')
    ? { data: has(query, 'is', 'archived_at', null) ? [] : [rows[0]], error: null }
    : defaultRespond(query)
  dialogButton('Publicar agora').click()
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('Este aviso foi arquivado.')
  expect(view.find('.notice').exists()).toBe(false)
  expect(view.get('textarea').element.value).toBe('Texto digitado DEMONSTRATIVO')
})

it('repetir depois de perder a resposta confirma o mesmo aviso', async () => {
  respond = (query) => {
    const sent = insertedNotice(query)
    if (!sent) return defaultRespond(query)
    if (rows.some((r) => r.id === sent.id)) return { data: null, error: { code: '23505' } }
    rows.push({ ...row(sent.id, sent.title, sent.published_at), body: sent.body })
    return { data: null, error: new Error('Failed to fetch') }
  }
  await open()
  await view.get('input[maxlength="240"]').setValue('Aviso DEMONSTRATIVO')
  await view.get('textarea').setValue('Texto DEMONSTRATIVO')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('Sem conexão')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(rows.filter((r) => r.title === 'Aviso DEMONSTRATIVO')).toHaveLength(1)
  expect(view.get('.notice').text()).toContain('Rascunho salvo.')
})

it('texto mudado depois de perder a resposta não é dado como gravado', async () => {
  respond = (query) => {
    const sent = insertedNotice(query)
    if (!sent) return defaultRespond(query)
    if (rows.some((r) => r.id === sent.id)) return { data: null, error: { code: '23505' } }
    rows.push({ ...row(sent.id, sent.title, sent.published_at), body: sent.body })
    return { data: null, error: new Error('Failed to fetch') }
  }
  await open()
  await view.get('input[maxlength="240"]').setValue('Aviso DEMONSTRATIVO')
  await view.get('textarea').setValue('Texto DEMONSTRATIVO')
  await view.get('form').trigger('submit')
  await flushPromises()
  await view.get('textarea').setValue('Texto mudado DEMONSTRATIVO')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('já tinha sido gravado antes')
  expect(view.find('.notice').exists()).toBe(false)
  expect(view.get('textarea').element.value).toBe('Texto mudado DEMONSTRATIVO')
  expect(view.findAll('li').some((item) => item.text().includes('Aviso DEMONSTRATIVO'))).toBe(true)
  // O envio seguinte troca o aviso gravado, em vez de repetir o mesmo erro.
  const stored = rows.find((r) => r.title === 'Aviso DEMONSTRATIVO')!
  saveResult = { data: [{ id: stored.id, published_at: null }], error: null }
  await view.get('form').trigger('submit')
  await flushPromises()
  const update = queries.find((q) => q.calls.some(([method]) => method === 'update'))!
  expect(has(update, 'eq', 'id', stored.id)).toBe(true)
  expect(view.get('.notice').text()).toContain('Rascunho salvo.')
})

it('texto mudado depois de publicar sem resposta avisa que salvar de novo cria outro aviso', async () => {
  const published = new Date(serverNow - 60_000).toISOString()
  respond = (query) => {
    const sent = insertedNotice(query)
    if (!sent) return defaultRespond(query)
    if (rows.some((r) => r.id === sent.id)) return { data: null, error: { code: '23505' } }
    rows.push({ ...row(sent.id, sent.title, published, { created_at: published }), body: sent.body })
    return { data: null, error: new Error('Failed to fetch') }
  }
  await open()
  await view.get('input[maxlength="240"]').setValue('Aviso DEMONSTRATIVO')
  await view.get('textarea').setValue('Texto DEMONSTRATIVO')
  await view.get('input[value="now"]').setValue(true)
  const publish = async () => {
    await view.get('form').trigger('submit')
    await flushPromises()
    dialogButton('Publicar agora').click()
    await flushPromises()
  }
  await publish()
  await view.get('textarea').setValue('Texto mudado DEMONSTRATIVO')
  await publish()
  expect(view.get('[role="alert"]').text()).toContain('sai um segundo aviso')
  expect(view.get('textarea').element.value).toBe('Texto mudado DEMONSTRATIVO')
  await publish()
  expect(new Set(queries.flatMap((q) => insertedNotice(q)?.id ?? [])).size).toBe(2)
})

it('arquivar o aviso em edição diz que o texto não salvo será descartado', async () => {
  await open()
  await view.get('[aria-label="Editar aviso Rascunho DEMONSTRATIVO"]').trigger('click')
  await view.get('textarea').setValue('Texto digitado DEMONSTRATIVO')
  await view.get('[aria-label="Arquivar aviso Rascunho DEMONSTRATIVO"]').trigger('click')
  await flushPromises()
  expect(document.body.textContent).toContain('não salvou será descartado')
})

it('mostra o erro quando o horário vence durante a confirmação', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(serverNow)
  const scheduled = serverNow + 8 * 60_000
  await open()
  await fillPersonal()
  await view.get('input[value="schedule"]').setValue(true)
  await view.get('input[type="datetime-local"]').setValue(toLocalInput(new Date(scheduled).toISOString()))
  await view.get('form').trigger('submit')
  await flushPromises()
  clock.mockReturnValue(scheduled + 60_000)
  dialogButton('Agendar publicação').click()
  await flushPromises()
  expect(view.get('#erro-data').text()).toContain('Agende com pelo menos 6 minutos')
  expect(queries.some((query) => insertedNotice(query))).toBe(false)
})

it('alerta dado pessoal e pede uma única confirmação antes de publicar', async () => {
  await open()
  await fillPersonal()
  expect(view.get('[data-testid="alerta-lgpd"]').text()).toContain('Atenção: dado pessoal')
  expect(view.get('[data-testid="alerta-lgpd"]').text()).toContain('CPF e telefone')
  await view.get('input[value="now"]').setValue(true)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(document.body.querySelectorAll('[role="alertdialog"]').length).toBe(1)
  expect(dialogText()).toContain('CPF e telefone')
  expect(dialogText()).toContain('não poderá ser editado')
  expect(queries.some((q) => q.calls.some(([m]) => m === 'insert'))).toBe(false)
  dialogButton('Voltar e revisar').click()
  await flushPromises()
  expect(document.body.querySelector('[role="alertdialog"]')).toBeNull()
  expect(queries.some((q) => q.calls.some(([m]) => m === 'insert'))).toBe(false)
  await view.get('form').trigger('submit')
  await flushPromises()
  dialogButton('Publicar agora').click()
  await flushPromises()
  expect(queries.some((q) => q.calls.some(([m]) => m === 'insert'))).toBe(true)
})

it('rascunho com dado pessoal não pede confirmação', async () => {
  await open()
  await view.get('input[maxlength="240"]').setValue('Rascunho com contato DEMONSTRATIVO')
  await view.get('textarea').setValue('E-mail obra@demonstrativo.example')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(document.body.querySelector('[role="alertdialog"]')).toBeNull()
  expect(queries.some((q) => q.calls.some(([m]) => m === 'insert'))).toBe(true)
})

it('valida sem balão nativo: erro junto ao campo, aria-invalid, resumo e foco no primeiro inválido', async () => {
  await open()
  expect(view.get('form').attributes('novalidate')).toBeDefined()
  await view.get('form').trigger('submit')
  await flushPromises()
  const title = view.get('#aviso-titulo')
  expect(title.attributes('aria-invalid')).toBe('true')
  expect(title.attributes('aria-describedby')).toBe('erro-titulo')
  expect(view.get('#erro-titulo').text()).toContain('título')
  expect(view.get('#aviso-texto').attributes('aria-invalid')).toBe('true')
  expect(view.get('[data-testid="resumo-erros"]').attributes('role')).toBe('alert')
  expect(queries.some((q) => q.calls.some(([m]) => m === 'insert'))).toBe(false)
})

it('botão de envio muda conforme a ação', async () => {
  await open()
  const button = () => view.get('form button:not([type="button"])').text()
  expect(button()).toBe('Salvar rascunho')
  await view.get('input[value="now"]').setValue(true)
  expect(button()).toBe('Publicar agora')
  await view.get('input[value="schedule"]').setValue(true)
  expect(button()).toBe('Agendar publicação')
})

it('arquivar com falha mantém o formulário em edição', async () => {
  await open()
  await view.get('[aria-label="Editar aviso Rascunho DEMONSTRATIVO"]').trigger('click')
  await flushPromises()
  expect(document.activeElement?.id).toBe('aviso-tipo')
  saveResult = { data: [], error: null }
  await view.get('[aria-label="Arquivar aviso Rascunho DEMONSTRATIVO"]').trigger('click')
  await flushPromises()
  dialogButton('Arquivar aviso').click()
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('Não foi possível salvar')
  expect((view.get('input[maxlength="240"]').element as HTMLInputElement).value).toBe('Rascunho DEMONSTRATIVO')
})

it('arquivar com sucesso limpa a edição e leva o foco ao título da lista', async () => {
  await open()
  await view.get('[aria-label="Editar aviso Rascunho DEMONSTRATIVO"]').trigger('click')
  await view.get('[aria-label="Arquivar aviso Rascunho DEMONSTRATIVO"]').trigger('click')
  await flushPromises()
  dialogButton('Arquivar aviso').click()
  await flushPromises()
  expect((view.get('input[maxlength="240"]').element as HTMLInputElement).value).toBe('')
  expect(document.activeElement?.id).toBe('lista-avisos')
})

it('lista com h2, h3 por aviso e data com prefixo', async () => {
  await open()
  expect(view.get('h2#lista-avisos').text()).toBe('Avisos da obra')
  expect(view.findAll('li h3').length).toBe(3)
  expect(view.text()).toContain('Agendado para')
  expect(view.text()).toContain('Publicado em')
  expect(view.text()).toContain('Publicado no portal')
})

it('mostra a ressalva nos tipos formais e a anuncia em região de status', async () => {
  await open()
  const notice = 'Aviso informativo; não substitui laudo, ART/RRT/TRT nem aceite formal.'
  expect(view.text()).not.toContain(notice)
  for (const type of ['validation', 'delivery', 'report', 'document']) {
    await view.get('select').setValue(type)
    expect(view.get('[data-testid="ressalva-legal"]').text()).toContain(`Atenção: ${notice}`)
    expect(view.get('[data-testid="ressalva-legal"]').element.parentElement?.getAttribute('role')).toBe('status')
  }
  await view.get('select').setValue('issue')
  expect(view.text()).not.toContain(notice)
})

it('aviso Etapa validada lembra de registrar e publicar a fotografia, sem bloquear', async () => {
  await open()
  expect(view.find('[data-testid="lembrete-fotografia"]').exists()).toBe(false)
  await view.get('select').setValue('validation')
  expect(view.get('[data-testid="lembrete-fotografia"]').text()).toContain('Atenção: O percentual mostrado ao cliente só muda depois que você registrar e publicar a fotografia de progresso.')
  expect(view.get('[data-testid="lembrete-fotografia"]').classes()).toContain('warning')
  await view.get('select').setValue('progress')
  expect(view.find('[data-testid="lembrete-fotografia"]').exists()).toBe(false)
})

it('Etapa validada: o diálogo repete o lembrete da fotografia e a publicação segue sem bloqueio', async () => {
  await open()
  await view.get('select').setValue('validation')
  await view.get('input[maxlength="240"]').setValue('Etapa validada DEMONSTRATIVA')
  await view.get('textarea').setValue('Etapa conferida pela equipe. Texto DEMONSTRATIVO.')
  await view.get('input[value="now"]').setValue(true)
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(dialogText()).toContain('O percentual mostrado ao cliente só muda depois que você registrar e publicar a fotografia de progresso.')
  expect(queries.some((q) => q.calls.some(([m]) => m === 'insert'))).toBe(false)
  dialogButton('Publicar agora').click()
  await flushPromises()
  expect(queries.some((q) => q.calls.some(([m]) => m === 'insert'))).toBe(true)
})

it('Etapa validada salva como rascunho sem diálogo', async () => {
  await open()
  await view.get('select').setValue('validation')
  await view.get('input[maxlength="240"]').setValue('Etapa validada DEMONSTRATIVA')
  await view.get('textarea').setValue('Texto DEMONSTRATIVO.')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(document.body.querySelector('[role="alertdialog"]')).toBeNull()
  expect(queries.some((q) => q.calls.some(([m]) => m === 'insert'))).toBe(true)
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

it('com texto aberto, editar outro aviso pergunta antes de substituir', async () => {
  const page = mount(ProjectUpdatesView, { attachTo: document.body, props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await flushPromises()
  await page.get('textarea').setValue('digitado e não salvo')
  await page.get('button[aria-label^="Editar aviso"]').trigger('click')
  await flushPromises()
  expect(document.body.querySelector('[role="alertdialog"]')?.textContent).toContain('Sair desta tela e descartar o que não foi salvo?')
  expect(page.get('textarea').element.value).toBe('digitado e não salvo')
  page.unmount()
})

it('falha ao carregar os avisos: mostra o erro e não diz que não há avisos', async () => {
  respond = (query) => (query.table === 'project_updates' ? { data: null, error: new TypeError('Failed to fetch') as never } : defaultRespond(query))
  await open()
  expect(view.get('[role="alert"]').text()).not.toBe('')
  expect(view.text()).not.toContain('Nenhum aviso ainda')
})

it('releitura que falha não diz "Nenhum aviso ainda"; a releitura boa seguinte volta a dizer', async () => {
  rows = []
  await open()
  expect(view.text()).toContain('Nenhum aviso ainda.')
  // Gravação aceita, mas a lista não volta: a tela vazia não pode afirmar que não há avisos.
  const send = async () => {
    await view.get('input[maxlength="240"]').setValue('Aviso DEMONSTRATIVO')
    await view.get('textarea[maxlength="8000"]').setValue('Texto DEMONSTRATIVO')
    await view.get('form').trigger('submit')
    await flushPromises()
  }
  respond = (query) => query.table === 'project_updates' && !query.calls.some(([m]) => m === 'update' || m === 'insert')
    ? { data: null, error: new Error('Failed to fetch') } : defaultRespond(query)
  await send()
  expect(view.text()).toContain('A lista não foi atualizada')
  expect(view.text()).not.toContain('Nenhum aviso ainda.')
  // A releitura seguinte dá certo (e ainda vazia): o aviso de lista vazia volta.
  respond = defaultRespond
  await send()
  expect(view.text()).not.toContain('A lista não foi atualizada')
  expect(view.text()).toContain('Nenhum aviso ainda.')
})

it('releitura que falha com dois avisos na tela: os dois continuam e "Nenhum aviso ainda" não aparece', async () => {
  rows = [row('rascunho', 'Rascunho DEMONSTRATIVO', null), row('agendado', 'Agendado DEMONSTRATIVO', future)]
  await open()
  respond = (query) => query.table === 'project_updates' && !query.calls.some(([m]) => m === 'update' || m === 'insert')
    ? { data: null, error: new Error('Failed to fetch') } : defaultRespond(query)
  await view.get('[aria-label="Editar aviso Rascunho DEMONSTRATIVO"]').trigger('click')
  await view.get('textarea').setValue('Texto novo DEMONSTRATIVO')
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.text()).toContain('A lista não foi atualizada')
  expect(view.text()).toContain('Rascunho DEMONSTRATIVO')
  expect(view.text()).toContain('Agendado DEMONSTRATIVO')
  expect(view.text()).not.toContain('Nenhum aviso ainda.')
})
