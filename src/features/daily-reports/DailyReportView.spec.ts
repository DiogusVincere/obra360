import 'fake-indexeddb/auto'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '@/features/offline/db'
import { syncState } from '@/features/offline/sync'
import { addAddendum, closeReport, readReport, type Addendum, type Report } from './api'
import { reactive } from 'vue'
import { resetTransitionForTests, runTransitionHooks, switching } from '@/features/auth/transition'
import DailyReportView from './DailyReportView.vue'
import { queueDraft } from './offline'

vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }))
// Esperas que os testes controlam: leitura da obra e rascunho guardado no aparelho (uma por exibição).
const waits = vi.hoisted(() => ({ project: null as Promise<void> | null, drafts: [] as Promise<void>[] }))
const sessionMock = vi.hoisted(() => ({ current: null as unknown as { user: { id: string } | null } }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => sessionMock.current }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: true }) }))
// A exportação em PDF tem teste próprio; aqui fica fora da tela.
vi.mock('./RdoPdfExport.vue', () => ({ default: { render: () => null } }))
vi.mock('./offline', async (original) => {
  const real = await original<typeof import('./offline')>()
  return { ...real, queueDraft: vi.fn(),
    pendingDraft: async (...args: Parameters<typeof real.pendingDraft>) => { await waits.drafts.shift(); return real.pendingDraft(...args) } }
})
vi.mock('./api', () => ({
  addAddendum: vi.fn(), closeReport: vi.fn(), readReport: vi.fn(),
  readProject: async () => { await waits.project; return { name: 'Obra DEMONSTRATIVA', status: 'in_progress', archived_at: null } },
  listReportDates: async () => [],
}))

const draft = { id: 'rdo', revision: 1, status: 'draft' } as Report
const closed = { ...draft, status: 'closed', content_hash: 'hash-demonstrativo' } as const
const snapshot = (report: Report) => ({ report, workforce: [], equipment: [], addenda: [], suggestedFrom: null })
const networkError = new TypeError('Failed to fetch')
let view: VueWrapper

beforeEach(async () => {
  vi.resetAllMocks()
  waits.project = null
  waits.drafts = []
  resetTransitionForTests()
  sessionMock.current = reactive({ user: { id: 'user' } as { id: string } | null })
  localStorage.clear()
  await db.cache.clear()
  await db.outbox.clear()
})

afterEach(() => {
  view?.unmount()
  vi.restoreAllMocks()
})

async function open(data: Awaited<ReturnType<typeof readReport>>) {
  vi.mocked(readReport).mockResolvedValue(data)
  view = mount(DailyReportView, {
    props: { orgId: 'org', projectId: 'obra' },
    global: { stubs: { RouterLink: true } },
  })
  await vi.waitFor(() => expect(view.text()).toContain('Obra DEMONSTRATIVA'))
}

function button(label: string) {
  const match = view.findAll('button').find((item) => item.text() === label)
  if (!match) throw new Error(label)
  return match
}

const OFFLINE_AFTER_WRITE = 'Gravação confirmada. A tela ainda não foi atualizada: isso acontece quando o servidor responder; se não, toque em “Tentar carregar novamente”.'

function setOnline(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value)
  window.dispatchEvent(new Event(value ? 'online' : 'offline'))
}

it('mostra o aviso de sucesso só depois que a releitura obrigatória termina', async () => {
  await open(snapshot(draft))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(closeReport).mockResolvedValue()
  let finishReread!: (value: ReturnType<typeof snapshot>) => void
  vi.mocked(readReport).mockReturnValueOnce(new Promise((resolve) => { finishReread = resolve }))
  await button('Fechar RDO').trigger('click')
  await vi.waitFor(() => expect(readReport).toHaveBeenCalledTimes(2))

  expect(closeReport).toHaveBeenCalledExactlyOnceWith('rdo', 1)
  expect(view.text()).not.toContain('RDO fechado.')
  finishReread(snapshot(closed))
  await vi.waitFor(() => expect(view.text()).toContain('RDO fechado.'))
  expect(view.text()).toContain('hash-demonstrativo')
})

it('sem internet na releitura, avisa e bloqueia; ao voltar a conexão, relê sozinho e mostra o RDO fechado', async () => {
  await open(snapshot(draft))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(closeReport).mockResolvedValue()
  vi.mocked(readReport).mockRejectedValueOnce(networkError)
  await button('Fechar RDO').trigger('click')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe(OFFLINE_AFTER_WRITE))

  expect(closeReport).toHaveBeenCalledExactlyOnceWith('rdo', 1)
  expect(view.text()).not.toContain('RDO fechado.')
  expect(button('Salvar rascunho').attributes('disabled')).toBeDefined()
  expect(button('Fechar RDO').attributes('disabled')).toBeDefined()

  setOnline(false)
  vi.mocked(readReport).mockResolvedValue(snapshot(closed))
  await vi.waitFor(() => expect(view.text()).toContain('Você pode salvar o rascunho neste aparelho'))
  expect(readReport).toHaveBeenCalledTimes(2)
  setOnline(true)
  await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(false))
  expect(view.text()).toContain('RDO fechado.')
  expect(view.findAll('button').some((item) => item.text() === 'Salvar rascunho')).toBe(false)
})

it('rascunho com edição salvo e releitura sem internet: ao voltar a conexão, relê sozinho e libera a edição', async () => {
  vi.mocked(queueDraft).mockResolvedValue('sent')
  await open(snapshot(draft))
  await view.findAll('label').find((item) => item.text() === 'Sem atividade no dia')?.get('input').setValue(true)
  vi.mocked(readReport).mockRejectedValueOnce(networkError)
  await view.findAll('form').find((item) => item.text().includes('Salvar rascunho'))?.trigger('submit')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe(OFFLINE_AFTER_WRITE))

  setOnline(false)
  await flushPromises()
  vi.mocked(readReport).mockResolvedValue(snapshot({ ...draft, revision: 2 }))
  setOnline(true)
  await vi.waitFor(() => expect(view.text()).toContain('Rascunho salvo.'))
  expect(view.find('[role="alert"]').exists()).toBe(false)
  expect(button('Salvar rascunho').attributes('disabled')).toBeUndefined()
})

it('troca de conta com a releitura pendente: a gravação de quem saiu não é anunciada para quem entrou', async () => {
  await open(snapshot(draft))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(closeReport).mockResolvedValue()
  let finishReread!: (value: ReturnType<typeof snapshot>) => void
  vi.mocked(readReport).mockReturnValueOnce(new Promise((resolve) => { finishReread = resolve }))
    .mockResolvedValue(snapshot(closed))
  await button('Fechar RDO').trigger('click')
  await vi.waitFor(() => expect(readReport).toHaveBeenCalledTimes(2))

  sessionMock.current.user = { id: 'outra' }
  await vi.waitFor(() => expect(view.text()).toContain('hash-demonstrativo'))
  finishReread(snapshot(closed))
  // Campo do adendo livre = a ação antiga terminou (a releitura dela ainda grava no IndexedDB antes).
  await vi.waitFor(() => expect(view.get<HTMLTextAreaElement>('textarea[maxlength="4000"]').element.disabled).toBe(false))
  expect(view.text()).not.toContain('RDO fechado.')
  // Nem a releitura antiga nem uma nova releitura anunciam a gravação da conta anterior.
  syncState.sentCount++
  await vi.waitFor(() => expect(readReport).toHaveBeenCalledTimes(4))
  await flushPromises()
  expect(view.text()).not.toContain('RDO fechado.')
})

const STALE_REREAD = 'A gravação foi confirmada. Atualize o RDO antes de continuar.'

it('releitura que ainda devolve o rascunho não anuncia o fechamento nem libera a edição', async () => {
  await open(snapshot(draft))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(closeReport).mockResolvedValue()
  await button('Fechar RDO').trigger('click')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe(STALE_REREAD))
  expect(view.text()).not.toContain('RDO fechado.')
  expect(button('Salvar rascunho').attributes('disabled')).toBeDefined()

  vi.mocked(readReport).mockResolvedValue(snapshot(closed))
  await button('Tentar carregar novamente').trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('RDO fechado.'))
})

it('rascunho salvo só é anunciado quando a releitura traz a revisão nova', async () => {
  vi.mocked(queueDraft).mockResolvedValue('sent')
  await open(snapshot(draft))
  await view.findAll('form').find((item) => item.text().includes('Salvar rascunho'))?.trigger('submit')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe(STALE_REREAD))
  expect(view.text()).not.toContain('Rascunho salvo.')

  vi.mocked(readReport).mockResolvedValue(snapshot({ ...draft, revision: 2 }))
  await button('Tentar carregar novamente').trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('Rascunho salvo.'))
  expect(button('Salvar rascunho').attributes('disabled')).toBeUndefined()
})

it('releitura recusada pelo servidor mantém o bloqueio e pede atualização manual', async () => {
  await open(snapshot(draft))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(closeReport).mockResolvedValue()
  vi.mocked(readReport).mockRejectedValueOnce({ code: '42501', message: 'permission denied' })
  await button('Fechar RDO').trigger('click')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text())
    .toBe('A gravação foi confirmada. Atualize o RDO antes de continuar.'))
  expect(button('Salvar rascunho').attributes('disabled')).toBeDefined()

  vi.mocked(readReport).mockResolvedValue(snapshot(closed))
  await button('Tentar carregar novamente').trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('hash-demonstrativo'))
  expect(view.text()).toContain('RDO fechado.')
  expect(view.findAll('button').some((item) => item.text() === 'Salvar rascunho')).toBe(false)
})

it('preserva o texto e a chave de idempotência do adendo após perda da resposta e sincronização', async () => {
  await open(snapshot(closed))
  const text = 'Correção DEMONSTRATIVA'
  const textarea = view.get<HTMLTextAreaElement>('textarea[maxlength="4000"]')
  const addendumForm = view.get('section form')
  await textarea.setValue(text)
  vi.mocked(addAddendum).mockRejectedValueOnce(networkError).mockResolvedValueOnce()
  await addendumForm.trigger('submit')
  await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(true))
  syncState.sentCount++
  await vi.waitFor(() => {
    expect(readReport).toHaveBeenCalledTimes(2)
    expect(textarea.element.disabled).toBe(false)
  })
  expect(textarea.element.value).toBe(text)
  vi.mocked(readReport).mockImplementation(async () => ({ ...snapshot(closed),
    addenda: [{ id: vi.mocked(addAddendum).mock.calls[0]?.[1], text, created_at: '2026-12-12T12:00:00Z' } as Addendum] }))
  await addendumForm.trigger('submit')
  await vi.waitFor(() => expect(view.text()).toContain('Adendo registrado.'))

  expect(addAddendum).toHaveBeenCalledTimes(2)
  expect(vi.mocked(addAddendum).mock.calls[1]).toEqual(vi.mocked(addAddendum).mock.calls[0])
  expect(textarea.element.value).toBe('')
})

it('troca de conta ou saída: o adendo não enviado é guardado sob o dono e volta depois do reload', async () => {
  await open(snapshot(closed))
  await view.get('textarea[maxlength="4000"]').setValue('Adendo DEMONSTRATIVO')
  await runTransitionHooks('user')
  view.unmount()
  await open(snapshot(closed))
  await vi.waitFor(() => expect(view.get<HTMLTextAreaElement>('textarea[maxlength="4000"]').element.value).toBe('Adendo DEMONSTRATIVO'))
})

it('recarga da página: adendo já guardado no aparelho não pergunta; texto novo pergunta', async () => {
  const asks = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  await open(snapshot(closed))
  const field = () => view.get<HTMLTextAreaElement>('textarea[maxlength="4000"]')
  await field().setValue('Adendo DEMONSTRATIVO')
  expect(asks()).toBe(true)
  await runTransitionHooks('user')
  view.unmount()
  await open(snapshot(closed))
  await vi.waitFor(() => expect(field().element.value).toBe('Adendo DEMONSTRATIVO'))
  expect(asks()).toBe(false)
  await field().setValue('Adendo DEMONSTRATIVO com mais texto')
  expect(asks()).toBe(true)
})

it('ignora a sugestão de efetivo de um RDO anterior à véspera', async () => {
  await open({
    report: null,
    addenda: [],
    suggestedFrom: '2000-01-01',
    workforce: [{ id: 'entry', role_name: 'Equipe DEMONSTRATIVA', own_or_third: 'own', quantity: 2 }],
    equipment: [{ id: 'eq', role_name: 'Betoneira DEMONSTRATIVA', own_or_third: 'third', quantity: 1 }],
  })
  expect(view.find('input[list="rdo-workforce-roles"]').exists()).toBe(false)
  expect(view.find('input[list="rdo-equipment-names"]').exists()).toBe(false)
})

function yesterday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  const day = ['year', 'month', 'day'].map((role) => parts.find((part) => part.type === role)?.value).join('-')
  return new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
}

it('pré-preenche os equipamentos com os do RDO da véspera para confirmar', async () => {
  await open({
    report: null,
    addenda: [],
    suggestedFrom: yesterday(),
    workforce: [],
    equipment: [{ id: 'eq', role_name: 'Betoneira DEMONSTRATIVA', own_or_third: 'third', quantity: 2 }],
  })
  const field = view.get<HTMLInputElement>('input[list="rdo-equipment-names"]')
  expect(field.element.value).toBe('Betoneira DEMONSTRATIVA')
  expect(view.text()).toContain('Equipamentos copiados do RDO de')
  expect(view.text()).not.toContain('Revise o efetivo copiado')
})

it('envia equipamentos e anotações livres ao salvar o rascunho', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await open({
    ...snapshot(draft),
    equipment: [{ id: 'eq', role_name: 'Betoneira DEMONSTRATIVA', own_or_third: 'third', quantity: 2 }],
  })
  const label = view.findAll('label').find((item) => item.text().startsWith('Materiais recebidos'))
  await label?.get('textarea').setValue('Cimento DEMONSTRATIVO')
  await view.get('input[list="rdo-equipment-names"]').setValue('Gerador DEMONSTRATIVO')
  await view.findAll('form').find((item) => item.text().includes('Salvar rascunho'))?.trigger('submit')
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  expect(vi.mocked(queueDraft).mock.calls[0]?.[0]).toMatchObject({
    equipment: [{ id: 'eq', role_name: 'Gerador DEMONSTRATIVO', own_or_third: 'third', quantity: 2 }],
    materialsNote: 'Cimento DEMONSTRATIVO', visitsNote: '', occurrencesNote: '', pendingNote: '', nextDayPlan: '',
  })
})

it('carrega as anotações livres do RDO e mostra os rótulos em português', async () => {
  await open(snapshot({ ...draft, pending_note: 'Aguardando laudo DEMONSTRATIVO', next_day_plan: 'Concretar laje DEMONSTRATIVA' } as Report))
  for (const label of ['Materiais recebidos', 'Visitas', 'Ocorrências', 'Pendências', 'Plano do dia seguinte']) {
    expect(view.findAll('label').some((item) => item.text().startsWith(label))).toBe(true)
  }
  const values = view.findAll('textarea').map((item) => item.element.value)
  expect(values).toContain('Aguardando laudo DEMONSTRATIVO')
  expect(values).toContain('Concretar laje DEMONSTRATIVA')
})

const twoEquipment = {
  ...snapshot(draft),
  equipment: [
    { id: 'eq1', role_name: 'Betoneira DEMONSTRATIVA', own_or_third: 'third', quantity: 2 },
    { id: 'eq2', role_name: 'Gerador DEMONSTRATIVO', own_or_third: 'own', quantity: 1 },
  ],
} as Awaited<ReturnType<typeof readReport>>

it('troca de conta: linha incompleta fica de fora e o resto do rascunho é guardado', async () => {
  await open(twoEquipment)
  await view.findAll('input[list="rdo-equipment-names"]')[1]?.setValue('')
  await runTransitionHooks('user')
  const [op] = await db.outbox.where('user_id').equals('user').toArray()
  expect(op?.payload).toMatchObject({ equipment: [{ id: 'eq1', role_name: 'Betoneira DEMONSTRATIVA' }] })
  expect((op?.payload as { equipment: unknown[] }).equipment).toHaveLength(1)
})

it('troca de conta: dono fixado no primeiro usuário, mesmo se a tela montou antes dele (rascunho não se perde)', async () => {
  sessionMock.current.user = null
  vi.mocked(readReport).mockResolvedValue(twoEquipment)
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  sessionMock.current.user = { id: 'primeiro' }
  await vi.waitFor(() => expect(view.text()).toContain('Obra DEMONSTRATIVA'))
  await view.findAll('input[list="rdo-equipment-names"]')[0]?.setValue('Betoneira B DEMONSTRATIVA')
  switching.value = true
  await runTransitionHooks('primeiro')
  expect(await db.outbox.where('user_id').equals('primeiro').count()).toBe(1)
})

// Rede lenta (onLine verdadeiro): a cópia aparece no tempo-limite de cachedRead (2,5 s) e a resposta chega depois.
async function openSlow() {
  await open(snapshot({ ...draft, occurrences_note: 'antigo' } as Report))
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  view.unmount()
  let answer!: (value: ReturnType<typeof snapshot>) => void
  vi.mocked(readReport).mockReturnValue(new Promise((resolve) => { answer = resolve }))
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('O servidor ainda não respondeu. Mostrando o RDO salvo'), { timeout: 5_000 })
  const note = () => view.findAll('label').find((item) => item.text().startsWith('Ocorrências'))!.get('textarea')
  return { note, answer: (text: string, revision = 1) => answer(snapshot({ ...draft, revision, occurrences_note: text } as Report)) }
}

it('rede lenta: a resposta que chega depois da cópia atualiza a tela e tira o aviso de cópia', async () => {
  const { note, answer } = await openSlow()
  expect(note().element.value).toBe('antigo')
  answer('novo')
  await vi.waitFor(() => expect(view.text()).not.toContain('ainda não respondeu'))
  expect(note().element.value).toBe('novo')
}, 15_000)

it('rede lenta com edição aberta: a resposta tardia tira o aviso, mas não mexe no que foi digitado', async () => {
  const { note, answer } = await openSlow()
  await note().setValue('digitado')
  answer('novo')
  await vi.waitFor(() => expect(view.text()).not.toContain('ainda não respondeu'))
  expect(note().element.value).toBe('digitado')
  expect(view.text()).not.toContain('mudou no servidor')
}, 15_000)

it('rede lenta com edição aberta: revisão nova no servidor é avisada, sem tocar no texto digitado', async () => {
  const { note, answer } = await openSlow()
  await note().setValue('digitado')
  answer('de outra pessoa', 2)
  await vi.waitFor(() => expect(view.text()).toContain('mudou no servidor'))
  expect(note().element.value).toBe('digitado')
}, 15_000)

it('releitura lenta depois de gravar: a resposta tardia libera a tela e anuncia a gravação', async () => {
  await open(snapshot(draft))
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(closeReport).mockResolvedValue()
  let answer!: (value: ReturnType<typeof snapshot>) => void
  vi.mocked(readReport).mockReturnValue(new Promise((resolve) => { answer = resolve }))
  await button('Fechar RDO').trigger('click')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe(OFFLINE_AFTER_WRITE), { timeout: 5_000 })
  answer(snapshot(closed))
  await vi.waitFor(() => expect(view.text()).toContain('RDO fechado.'))
  expect(view.find('[role="alert"]').exists()).toBe(false)
}, 15_000)

it('navegador diz "sem rede" por engano e não há cópia: "Tentar carregar novamente" vai ao servidor', async () => {
  setOnline(false)
  vi.mocked(readReport).mockResolvedValue(snapshot(draft))
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(button('Tentar carregar novamente')).toBeTruthy())
  expect(readReport).not.toHaveBeenCalled()
  await button('Tentar carregar novamente').trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('Obra DEMONSTRATIVA'))
})

it('com erro na tela, o aviso de que os dados são a cópia do aparelho continua', async () => {
  await open(snapshot(draft))
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  view.unmount()
  setOnline(false)
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('Mostrando o RDO salvo'))
  vi.mocked(queueDraft).mockRejectedValue(new Error('recusado'))
  await view.findAll('form').find((item) => item.text().includes('Salvar rascunho'))?.trigger('submit')
  await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(true))
  expect(view.text()).toContain('Mostrando o RDO salvo')
})

it('rede lenta com edição aberta: login vencido avisa e mantém o texto; permissão negada limpa a tela', async () => {
  for (const [err, kept] of [[{ code: 'PGRST303', status: 401 }, true], [{ code: '42501', status: 403 }, false]] as const) {
    view?.unmount()
    await db.cache.clear()
    await open(snapshot({ ...draft, occurrences_note: 'antigo' } as Report))
    await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
    view.unmount()
    let refuse!: (err: unknown) => void
    vi.mocked(readReport).mockReturnValue(new Promise((_resolve, reject) => { refuse = reject }))
    view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
    await vi.waitFor(() => expect(view.text()).toContain('O servidor ainda não respondeu. Mostrando o RDO salvo'), { timeout: 5_000 })
    const note = view.findAll('textarea').find((t) => t.element.value === 'antigo')!
    await note.setValue('digitado')
    refuse(Object.assign(new Error('recusado'), err))
    await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(true))
    const typed = () => view.findAll('textarea').some((t) => t.element.value === 'digitado')
    expect(typed()).toBe(kept)
    if (!kept) continue
    // "Tentar de novo" com o login ainda vencido também não apaga o texto.
    vi.mocked(readReport).mockRejectedValue(Object.assign(new Error('login ainda vencido'), err))
    await button('Tentar de novo').trigger('click')
    await vi.waitFor(() => expect(view.find('[role="alert"]').text()).toContain('login ainda vencido'))
    expect(typed()).toBe(true)
  }
}, 20_000)

it('rede lenta: RDO recusado (403) não volta à tela quando a leitura da obra chega depois', async () => {
  await open(snapshot({ ...draft, occurrences_note: 'antigo' } as Report))
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  view.unmount()
  let arrive!: () => void
  waits.project = new Promise((resolve) => { arrive = resolve })
  let refuse!: (err: unknown) => void
  vi.mocked(readReport).mockReturnValue(new Promise((_resolve, reject) => { refuse = reject }))
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('O servidor ainda não respondeu. Mostrando o RDO salvo'), { timeout: 5_000 })
  refuse(Object.assign(new Error('permission denied'), { code: '42501', status: 403 }))
  await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(true))
  arrive()
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(view.text()).not.toContain('Obra DEMONSTRATIVA')
  expect(view.findAll('textarea')).toHaveLength(0)
}, 15_000)

it('exibição da cópia que termina depois da resposta nova não cobre a resposta', async () => {
  await open(snapshot({ ...draft, occurrences_note: 'antigo' } as Report))
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  view.unmount()
  let release!: () => void
  waits.drafts = [new Promise((resolve) => { release = resolve })]
  let answer!: (value: ReturnType<typeof snapshot>) => void
  vi.mocked(readReport).mockReturnValue(new Promise((resolve) => { answer = resolve }))
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  const note = () => view.findAll('label').find((item) => item.text().startsWith('Ocorrências'))?.get('textarea').element.value
  // A cópia chega aos 2,5 s e a exibição dela fica presa na leitura do rascunho.
  await vi.waitFor(() => expect(waits.drafts).toHaveLength(0), { timeout: 5_000 })
  answer(snapshot({ ...draft, occurrences_note: 'novo' } as Report))
  await vi.waitFor(() => expect(note()).toBe('novo'))
  release()
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(note()).toBe('novo')
}, 15_000)

const submitDraft = () => view.findAll('form').find((item) => item.text().includes('Salvar rascunho'))!.trigger('submit')

it('sem rede, a cópia mais antiga que o rascunho já confirmado não vira "mudou no servidor"', async () => {
  await open(snapshot(draft))
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  const { confirmationKey } = await import('./offline')
  const day = (await db.cache.toArray()).find((item) => (item.value as { report?: Report }).report)!
  const date = day.key.split(':').at(-1)!
  // Revisão 2 gravada por este aparelho; a cópia de leitura ainda é a 1.
  await db.cache.put({ key: confirmationKey('user', 'org', 'obra', date), user_id: 'user', saved_at: new Date().toISOString(),
    value: { id: 'rdo', revision: 2, workforce: [], equipment: [], occurrencesNote: 'confirmado' } })
  view.unmount()
  setOnline(false)
  vi.mocked(readReport).mockRejectedValue(networkError)
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('Mostrando o RDO salvo'))
  const note = view.findAll('label').find((item) => item.text().startsWith('Ocorrências'))!.get('textarea')
  expect(note.element.value).toBe('confirmado')
  await note.setValue('digitado')
  const calls = vi.mocked(readReport).mock.calls.length
  await button('Tentar de novo').trigger('click')
  await vi.waitFor(() => expect(vi.mocked(readReport).mock.calls.length).toBeGreaterThan(calls))
  await vi.waitFor(() => expect(button('Tentar de novo').attributes('disabled')).toBeUndefined())
  expect(note.element.value).toBe('digitado')
  expect(view.text()).not.toContain('mudou no servidor')
})

it('gravação confirmada com a releitura falhando: o aviso "mudou no servidor" sai', async () => {
  const { note, answer } = await openSlow()
  await note().setValue('digitado')
  answer('de outra pessoa', 2)
  await vi.waitFor(() => expect(view.text()).toContain('mudou no servidor'))
  vi.mocked(queueDraft).mockResolvedValue('sent')
  vi.mocked(readReport).mockRejectedValue(networkError)
  await submitDraft()
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe(OFFLINE_AFTER_WRITE), { timeout: 5_000 })
  expect(view.text()).not.toContain('mudou no servidor')
}, 15_000)

it('rascunho que só entrou na fila: o aviso "mudou no servidor" continua, porque nada foi confirmado', async () => {
  const { note, answer } = await openSlow()
  await note().setValue('digitado')
  answer('de outra pessoa', 2)
  await vi.waitFor(() => expect(view.text()).toContain('mudou no servidor'))
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await submitDraft()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalled())
  await flushPromises()
  expect(view.text()).toContain('mudou no servidor')
}, 15_000)
