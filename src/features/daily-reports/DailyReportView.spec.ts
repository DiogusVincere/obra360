import 'fake-indexeddb/auto'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '@/features/offline/db'
import { syncState } from '@/features/offline/sync'
import { addAddendum, closeReport, readReport, type Addendum, type Report } from './api'
import { reactive } from 'vue'
import { enterReadOnly, leaveReadOnly } from '@/features/offline/readOnlyMode'
import { resetTransitionForTests, runTransitionHooks, switching } from '@/features/auth/transition'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import DailyReportView from './DailyReportView.vue'
import PhotoButton from '@/features/photos/PhotoButton.vue'
import { queueDraft } from './offline'
import { canSendPhotos, listServiceOptions } from './api'

const leaveGuard = vi.hoisted(() => ({ current: null as null | (() => boolean) }))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }),
  useRouter: () => ({ beforeEach: (guard: () => boolean) => { leaveGuard.current = guard; return () => {} } }) }))
// Esperas que os testes controlam: leitura da obra e rascunho guardado no aparelho (uma por exibição).
const waits = vi.hoisted(() => ({ project: null as Promise<void> | null, drafts: [] as Promise<void>[] }))
const sessionMock = vi.hoisted(() => ({ current: null as unknown as { user: { id: string } | null } }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => sessionMock.current }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: true }) }))
// A exportação em PDF tem teste próprio; aqui fica fora da tela.
vi.mock('./LazyRdoPdfExport.vue', () => ({ default: { render: () => null } }))
vi.mock('./offline', async (original) => {
  const real = await original<typeof import('./offline')>()
  return { ...real, queueDraft: vi.fn(),
    pendingDraft: async (...args: Parameters<typeof real.pendingDraft>) => { await waits.drafts.shift(); return real.pendingDraft(...args) } }
})
vi.mock('./api', () => ({
  addAddendum: vi.fn(), closeReport: vi.fn(), readReport: vi.fn(), canSendPhotos: vi.fn(),
  readProject: async () => { await waits.project; return { name: 'Obra DEMONSTRATIVA', status: 'in_progress', archived_at: null } },
  listReportDates: async () => [{ report_date: '2020-01-02', status: 'closed' }, { report_date: '2020-01-03', status: 'draft' }],
  listServiceOptions: vi.fn(),
}))

const draft = { id: 'rdo', revision: 1, status: 'draft' } as Report
const closed = { ...draft, status: 'closed', content_hash: 'hash-demonstrativo' } as const
const snapshot = (report: Report) => ({ report, workforce: [], equipment: [], services: [], photos: [], addenda: [], suggestedFrom: null })
const networkError = new TypeError('Failed to fetch')
let view: VueWrapper

beforeEach(async () => {
  vi.resetAllMocks()
  waits.project = null
  waits.drafts = []
  vi.mocked(canSendPhotos).mockResolvedValue(true)
  vi.mocked(listServiceOptions).mockResolvedValue([{ id: 'node', name: 'Alvenaria DEMONSTRATIVA' }])
  resetTransitionForTests()
  sessionMock.current = reactive({ user: { id: 'user' } as { id: string } | null })
  localStorage.clear()
  await db.cache.clear()
  await db.outbox.clear()
})

afterEach(() => {
  view?.unmount()
  leaveReadOnly()
  vi.restoreAllMocks()
})

// Os dados simulados podem omitir serviços e fotos, como o cache antigo da tela.
async function open(data: object) {
  vi.mocked(readReport).mockResolvedValue(data as Awaited<ReturnType<typeof readReport>>)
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
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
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
  // O botão que tinha o foco sumiu: o foco vai para o título do RDO fechado.
  await vi.waitFor(() => expect(focus.mock.contexts.map((el) => (el as HTMLElement).textContent?.trim())).toContain('RDO fechado'))
  // O aviso de sucesso é uma região viva que já existia vazia, não um parágrafo que nasce com o texto.
  expect(view.findAll('div[role="status"]').some((region) => region.text() === 'RDO fechado.')).toBe(true)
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
  await open(snapshot(closed))
  const field = () => view.get<HTMLTextAreaElement>('textarea[maxlength="4000"]')
  await field().setValue('Adendo DEMONSTRATIVO')
  expect(hasUnsavedEdits()).toBe(true)
  await runTransitionHooks('user')
  view.unmount()
  await open(snapshot(closed))
  await vi.waitFor(() => expect(field().element.value).toBe('Adendo DEMONSTRATIVO'))
  expect(hasUnsavedEdits()).toBe(false)
  // No modo só leitura o adendo volta igual, sem campo para editar: a recarga da recuperação não pode perguntar.
  view.unmount()
  enterReadOnly({ uid: 'user', email: null, expiresAtMs: Date.now() - 1, iatMs: null })
  await open(snapshot(closed))
  expect(hasUnsavedEdits()).toBe(false)
  view.unmount()
  leaveReadOnly()
  await open(snapshot(closed))
  await field().setValue('Adendo DEMONSTRATIVO com mais texto')
  expect(hasUnsavedEdits()).toBe(true)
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
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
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
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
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
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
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
    await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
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
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
  view.unmount()
  let arrive!: () => void
  waits.project = new Promise((resolve) => { arrive = resolve })
  let refuse!: (err: unknown) => void
  vi.mocked(readReport).mockReturnValue(new Promise((_resolve, reject) => { refuse = reject }))
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('O servidor ainda não respondeu. Mostrando o RDO salvo'), { timeout: 5_000 })
  refuse(Object.assign(new Error('permission denied'), { code: '42501', status: 403 }))
  await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(true))
  const put = vi.spyOn(db.cache, 'put')
  arrive()
  // Espera a resposta tardia ser gravada; a tela só a mostraria depois de ler a fila, então estas leituras vêm atrás.
  await vi.waitFor(() => expect(put).toHaveBeenCalled())
  await put.mock.results[0]!.value
  await new Promise((resolve) => setTimeout(resolve, 0))
  await db.outbox.toArray()
  await db.cache.toArray()
  await flushPromises()
  expect(view.text()).not.toContain('Obra DEMONSTRATIVA')
  expect(view.findAll('textarea')).toHaveLength(0)
}, 15_000)

it('exibição da cópia que termina depois da resposta nova não cobre a resposta', async () => {
  await open(snapshot({ ...draft, occurrences_note: 'antigo' } as Report))
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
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
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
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

it('serviços e fotos do dia: escolhe o serviço, recebe a foto da linha e envia os dois ao salvar', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await open(snapshot(draft))
  const select = view.findAll('select').find((item) => item.find('option[value="node"]').exists())!
  await select.setValue('node')
  await button('Adicionar serviço').trigger('click')
  expect(view.text()).toContain('Alvenaria DEMONSTRATIVA')
  await view.get('input[placeholder^="Ex.: 3º"]').setValue('Eixo A DEMONSTRATIVO')
  view.getComponent(PhotoButton).vm.$emit('status', { kind: 'notice', text: 'Foto salva no aparelho.', photoId: 'foto-1' })
  await flushPromises()
  expect(view.get('[data-testid="rdo-fotos"]').text()).toContain('1 foto(s)')
  await view.findAll('form').find((item) => item.text().includes('Salvar rascunho'))?.trigger('submit')
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  const sent = vi.mocked(queueDraft).mock.calls[0]?.[0]
  expect(sent?.photos).toEqual(['foto-1'])
  expect(sent?.services).toMatchObject([{ wbs_node_id: 'node', node_name: 'Alvenaria DEMONSTRATIVA', note: 'Eixo A DEMONSTRATIVO' }])
})

it('serviços e fotos do RDO fechado aparecem sem botões de edição', async () => {
  await open({ ...snapshot(closed as unknown as Report),
    services: [{ id: 's1', wbs_node_id: 'node', node_name: 'Alvenaria DEMONSTRATIVA', note: null }], photos: ['f1', 'f2'] })
  expect(view.text()).toContain('Alvenaria DEMONSTRATIVA')
  expect(view.get('[data-testid="rdo-fotos"]').text()).toContain('2 foto(s)')
  expect(view.findAllComponents(PhotoButton)).toHaveLength(0)
  expect(view.findAll('button').some((item) => item.text() === 'Remover serviço')).toBe(false)
})

const save = () => view.findAll('form').find((item) => item.text().includes('Salvar rascunho'))?.trigger('submit')
const withService = { id: 's1', wbs_node_id: 'node', node_name: 'Alvenaria DEMONSTRATIVA', note: null }

it('cópia do app anterior sem as listas: não envia serviços nem fotos (o servidor preserva) e trava a seção', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await open({ report: draft, workforce: [], equipment: [], addenda: [], suggestedFrom: null })
  expect(view.text()).toContain('não estão neste aparelho')
  await view.get('select').setValue('sun')
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  const sent = vi.mocked(queueDraft).mock.calls[0]?.[0]
  expect(sent?.services).toBeUndefined()
  expect(sent?.photos).toBeUndefined()
})

it('remover o último serviço envia a lista vazia', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await open({ ...snapshot(draft), services: [withService] })
  // O botão repetido por serviço diz de qual se trata.
  expect(button('Remover serviço').attributes('aria-label')).toBe('Remover serviço Alvenaria DEMONSTRATIVA')
  await button('Remover serviço').trigger('click')
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  expect(vi.mocked(queueDraft).mock.calls[0]?.[0].services).toEqual([])
})

it('durante a captura não salva nem fecha; depois a foto entra', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await open({ ...snapshot(draft), services: [withService] })
  const photo = view.getComponent(PhotoButton)
  photo.vm.$emit('busy', true)
  await flushPromises()
  expect(button('Salvar rascunho').attributes('disabled')).toBeDefined()
  expect(button('Fechar RDO').attributes('disabled')).toBeDefined()
  await save()
  expect(queueDraft).not.toHaveBeenCalled()
  photo.vm.$emit('status', { kind: 'notice', text: 'ok', photoId: 'foto-1' })
  photo.vm.$emit('busy', false)
  await flushPromises()
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  expect(vi.mocked(queueDraft).mock.calls[0]?.[0].photos).toEqual(['foto-1'])
})

it('sem permissão de atualizar serviços não há botão de foto', async () => {
  vi.mocked(canSendPhotos).mockResolvedValue(false)
  const access = await import('@/features/projects/access')
  vi.spyOn(access, 'workspaceAccess').mockResolvedValue({ staff: true, edit: false, manageUsers: false })
  await open({ ...snapshot(draft), services: [withService] })
  expect(view.findAllComponents(PhotoButton)).toHaveLength(0)
  expect(view.text()).toContain('sem permissão para atualizar serviços')
})

it('a 101ª foto não é capturada: o botão trava com as vagas cheias ou reservadas', async () => {
  await open({ ...snapshot(draft), services: [withService], photos: Array.from({ length: 99 }, (_, i) => `f${i}`) })
  const photo = view.getComponent(PhotoButton)
  expect(photo.props('disabled')).toBe(false)
  photo.vm.$emit('busy', true)
  await flushPromises()
  expect(photo.props('disabled')).toBe(true)
})

it('mostra a recusa do envio de uma foto vinculada', async () => {
  await db.outbox.add({ op_id: 'foto-recusada', user_id: 'user', type: 'attachment.upload', payload: {}, org_id: 'org',
    project_id: 'obra', target_id: 'node', label: 'Foto', status: 'error', attempts: 1, next_attempt_at: 0,
    last_error: 'Serviço inativo não recebe fotos', created_at: new Date().toISOString() } as never)
  await open({ ...snapshot(draft), photos: ['foto-recusada'] })
  await vi.waitFor(() => expect(view.text()).toContain('A foto 1 foi recusada: Serviço inativo não recebe fotos'))
})

it('remover o serviço e a foto depois de salvar sem rede, sem reabrir, envia as listas vazias', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await open(snapshot(draft))
  await view.findAll('select').find((item) => item.find('option[value="node"]').exists())!.setValue('node')
  await button('Adicionar serviço').trigger('click')
  view.getComponent(PhotoButton).vm.$emit('status', { kind: 'notice', text: 'ok', photoId: 'foto-1' })
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  await flushPromises()
  await button('Desvincular').trigger('click')
  await button('Remover serviço').trigger('click')
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledTimes(2))
  expect(vi.mocked(queueDraft).mock.calls[1]?.[0]).toMatchObject({ services: [], photos: [] })
})

async function rejected(local: object) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
  await db.outbox.add({ op_id: 'recusado', user_id: 'user', type: 'daily_report.upsert_draft_sides', org_id: 'org',
    project_id: 'obra', target_id: 'rdo', label: 'RDO', status: 'error', attempts: 1, next_attempt_at: 0,
    last_error: 'conflito', created_at: new Date().toISOString(),
    payload: { id: 'rdo', revision: 1, orgId: 'org', projectId: 'obra', date, morning: null, afternoon: null,
      workableMorning: null, workableAfternoon: null, morningNote: '', afternoonNote: '', noActivity: false,
      workforce: [], equipment: [], ...local } } as never)
}
const otherService = { id: 's2', wbs_node_id: 'outro', node_name: 'Reboco DEMONSTRATIVO', note: null }
async function recover() {
  await vi.waitFor(() => expect(button('Recuperar para revisar').attributes('disabled')).toBeUndefined())
  await button('Recuperar para revisar').trigger('click')
  await vi.waitFor(() => expect(view.text()).toMatch(/evise/))
  const notice = view.text()
  // A recusa sai da tela só quando a fila local avisa; até lá o botão fica preso e o envio é ignorado.
  await vi.waitFor(() => expect(button('Salvar rascunho').attributes('disabled')).toBeUndefined())
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  return { sent: vi.mocked(queueDraft).mock.calls[0]![0], notice }
}

it('recuperar após conflito mantém o serviço e a foto que outra pessoa salvou', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await rejected({ visitsNote: 'do aparelho', services: [{ ...withService, note: 'do aparelho' }], photos: ['f1'] })
  await open({ ...snapshot({ ...draft, revision: 2 }), services: [withService, otherService], photos: ['f1', 'f2'] })
  const { sent, notice } = await recover()
  expect(sent).toMatchObject({ revision: 2, visitsNote: 'do aparelho', photos: ['f1', 'f2'],
    services: [{ id: 's1', note: 'do aparelho' }, { id: 's2' }] })
  expect(notice).toContain('Outra pessoa salvou este RDO')
})

it('recuperar não duplica o mesmo serviço da EAP e avisa quando a soma das fotos passa do limite', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await rejected({ services: [{ ...withService, id: 'meu' }], photos: Array.from({ length: 100 }, (_, i) => `f${i}`) })
  await open({ ...snapshot({ ...draft, revision: 2 }), services: [withService], photos: ['de-outra-pessoa'] })
  const { sent, notice } = await recover()
  expect(sent.services).toMatchObject([{ id: 'meu' }])
  expect(sent.photos).toHaveLength(101)
  expect(notice).toContain('mais de 100')
})

it('recuperar rascunho sem as listas mantém as do servidor', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await rejected({})
  await open({ ...snapshot({ ...draft, revision: 2 }), services: [otherService], photos: ['f2'] })
  expect((await recover()).sent).toMatchObject({ services: [{ id: 's2' }], photos: ['f2'] })
})

it('recusa sem mudança no servidor não traz de volta o que foi removido no aparelho', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await rejected({ services: [], photos: [] })
  await open({ ...snapshot(draft), services: [withService], photos: ['f1'] })
  expect((await recover()).sent).toMatchObject({ services: [], photos: [] })
})

it('recuperar com o envio recusado já tirado da fila por outra aba não traz o rascunho antigo de volta', async () => {
  await rejected({ visitsNote: 'do aparelho' })
  await open(snapshot(draft))
  let answer!: (value: ReturnType<typeof snapshot>) => void
  vi.mocked(readReport).mockReturnValue(new Promise((resolve) => { answer = resolve }))
  await vi.waitFor(() => expect(button('Recuperar para revisar').attributes('disabled')).toBeUndefined())
  await button('Recuperar para revisar').trigger('click')
  // A outra aba descarta, ou recupera e salva: o item sai da fila enquanto esta espera o servidor.
  await db.outbox.delete('recusado')
  await vi.waitFor(() => expect(view.text()).not.toContain('Recuperar para revisar'))
  answer(snapshot({ ...draft, revision: 2 }))
  await vi.waitFor(() => expect(button('Salvar rascunho').attributes('disabled')).toBeUndefined())
  await flushPromises()
  expect(view.findAll('textarea').map((field) => field.element.value)).not.toContain('do aparelho')
  expect(view.text()).not.toContain('Outra pessoa salvou')
})

it('rede lenta: recuperar espera o servidor mesmo havendo cópia no aparelho', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await rejected({ visitsNote: 'do aparelho' })
  await open(snapshot(draft))
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
  // O servidor responde depois do tempo-limite em que a tela normalmente usaria a cópia (2,5 s).
  vi.mocked(readReport).mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(snapshot({ ...draft, revision: 2 })), 3_000)))
  await vi.waitFor(() => expect(button('Recuperar para revisar').attributes('disabled')).toBeUndefined())
  await button('Recuperar para revisar').trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('Outra pessoa salvou este RDO'), { timeout: 10_000 })
  expect(view.find('[role="alert"]').exists()).toBe(false)
}, 15_000)

const visits = () => view.findAll('textarea').map((field) => field.element.value)
async function review() {
  await rejected({ visitsNote: 'do aparelho' })
  await open(snapshot({ ...draft, revision: 2 }))
  await vi.waitFor(() => expect(button('Recuperar para revisar').attributes('disabled')).toBeUndefined())
  await button('Recuperar para revisar').trigger('click')
  await vi.waitFor(() => expect(button('Salvar rascunho').attributes('disabled')).toBeUndefined())
}

it('rascunho recuperado fica na fila até ser salvo: reabrir a tela oferece Recuperar de novo', async () => {
  await review()
  expect(visits()).toContain('do aparelho')
  expect(view.text()).toContain('Outra pessoa salvou este RDO')
  expect(view.text()).not.toContain('Recuperar para revisar')
  expect(button('Fechar RDO').attributes('disabled')).toBeDefined()
  view.unmount()
  await open(snapshot({ ...draft, revision: 2 }))
  await vi.waitFor(() => expect(button('Recuperar para revisar')).toBeDefined())
  expect(button('Descartar dados locais')).toBeDefined()
})

it('salvar o rascunho recuperado leva a revisão do servidor e diz qual envio substitui', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await review()
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  const [sent, , replaces] = vi.mocked(queueDraft).mock.calls[0]!
  expect(sent).toMatchObject({ revision: 2, visitsNote: 'do aparelho' })
  expect(replaces).toBe('recusado')
})

it('troca de conta durante a revisão: o texto é guardado no lugar do recusado', async () => {
  await review()
  await runTransitionHooks('user')
  const ops = await db.outbox.toArray()
  expect(ops).toMatchObject([{ status: 'pending', user_id: 'user', payload: { visitsNote: 'do aparelho' } }])
  expect(ops[0]!.op_id).not.toBe('recusado')
})

it.each([[false, 'digitado na tela'], [true, 'do aparelho']])('com texto não salvo, recuperar pergunta antes (resposta %s)', async (answer, expected) => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(answer)
  await rejected({ visitsNote: 'do aparelho' })
  await open(snapshot(draft))
  const field = view.findAll('label').find((item) => item.text().startsWith('Visitas'))!.get('textarea')
  await field.setValue('digitado na tela')
  await vi.waitFor(() => expect(button('Recuperar para revisar').attributes('disabled')).toBeUndefined())
  await button('Recuperar para revisar').trigger('click')
  await vi.waitFor(() => expect(visits()).toContain(expected))
  expect(confirm).toHaveBeenCalledOnce()
  expect(await db.outbox.count()).toBe(1)
  expect(readReport).toHaveBeenCalledTimes(answer ? 2 : 1)
})

it('com foto sendo salva não recupera; durante a recuperação não começa foto', async () => {
  await rejected({ visitsNote: 'do aparelho' })
  await open({ ...snapshot(draft), services: [withService] })
  await vi.waitFor(() => expect(button('Recuperar para revisar').attributes('disabled')).toBeUndefined())
  const photo = view.getComponent(PhotoButton)
  photo.vm.$emit('busy', true)
  await flushPromises()
  expect(button('Recuperar para revisar').attributes('disabled')).toBeDefined()
  photo.vm.$emit('busy', false)
  await flushPromises()

  let answer!: (value: object) => void
  vi.mocked(readReport).mockReturnValue(new Promise((resolve) => { answer = resolve as (value: object) => void }))
  await button('Recuperar para revisar').trigger('click')
  expect(view.getComponent(PhotoButton).element.closest('fieldset')!.disabled).toBe(true)
  answer({ ...snapshot(draft), services: [withService] })
  await vi.waitFor(() => expect(visits()).toContain('do aparelho'))
})

it('a saída da pergunta vale: cancelar, descartar e salvar leva o texto da tela', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
  await rejected({ visitsNote: 'do aparelho' })
  await open(snapshot(draft))
  const field = view.findAll('label').find((item) => item.text().startsWith('Visitas'))!.get('textarea')
  await field.setValue('digitado na tela')
  await vi.waitFor(() => expect(button('Recuperar para revisar').attributes('disabled')).toBeUndefined())
  await button('Recuperar para revisar').trigger('click')
  expect(confirm.mock.calls[0]![0]).toContain('cancele, descarte os dados locais e salve')

  await button('Descartar dados locais').trigger('click')
  await vi.waitFor(() => expect(button('Salvar rascunho').attributes('disabled')).toBeUndefined())
  await flushPromises()
  expect(field.element.value).toBe('digitado na tela')
  expect(readReport).toHaveBeenCalledOnce()
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  expect(vi.mocked(queueDraft).mock.calls[0]![0]).toMatchObject({ visitsNote: 'digitado na tela' })
})

it('sem edição na tela, recuperar não pergunta nada', async () => {
  const confirm = vi.spyOn(window, 'confirm')
  await review()
  expect(confirm).not.toHaveBeenCalled()
})

it('durante a captura não deixa sair da tela nem recarregar sem aviso', async () => {
  await open({ ...snapshot(draft), services: [withService] })
  expect(leaveGuard.current?.()).toBe(true)
  view.getComponent(PhotoButton).vm.$emit('busy', true)
  await flushPromises()
  expect(leaveGuard.current?.()).toBe(false)
  // O aviso do navegador e a atualização do app (unsavedGuard.ts e pwa.ts) consultam este registro.
  expect(hasUnsavedEdits()).toBe(true)
  view.getComponent(PhotoButton).vm.$emit('busy', false)
  await flushPromises()
  expect(leaveGuard.current?.()).toBe(true)
})

it.each([
  ['a permissão de foto', () => vi.mocked(canSendPhotos).mockRejectedValue(new TypeError('Failed to fetch'))],
  ['a lista de serviços', () => vi.mocked(listServiceOptions).mockRejectedValue(new TypeError('Failed to fetch'))],
])('falha ao ler %s não derruba a tela do RDO e a câmera continua disponível', async (_nome, fail) => {
  fail()
  await open({ ...snapshot(draft), services: [withService] })
  expect(view.find('p.error[role="alert"]').exists()).toBe(false)
  expect(view.findAllComponents(PhotoButton)).toHaveLength(1)
  expect(button('Salvar rascunho').exists()).toBe(true)
})

it.each([
  ['permissão de foto', canSendPhotos],
  ['lista de serviços', listServiceOptions],
])('recusa do servidor ao ler a %s segue a regra das outras leituras: 403 limpa a tela, login vencido mantém o texto', async (_nome, read) => {
  for (const [err, kept] of [[{ code: 'PGRST303', status: 401 }, true], [{ code: '42501', status: 403 }, false]] as const) {
    view?.unmount()
    await db.cache.clear()
    vi.mocked(read).mockResolvedValue((read === canSendPhotos ? true : []) as never)
    await open(snapshot({ ...draft, occurrences_note: 'antigo' } as Report))
    await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
    view.unmount()
    let refuse!: (err: unknown) => void
    vi.mocked(read).mockReturnValue(new Promise<never>((_resolve, reject) => { refuse = reject }))
    view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
    await vi.waitFor(() => expect(view.findAll('textarea').some((t) => t.element.value === 'antigo')).toBe(true), { timeout: 5_000 })
    await view.findAll('textarea').find((t) => t.element.value === 'antigo')!.setValue('digitado')
    refuse(Object.assign(new Error('recusado'), err))
    await vi.waitFor(() => expect(view.find('[role="alert"]').text()).toMatch(/recusado|permissão/))
    expect(view.findAll('textarea').some((t) => t.element.value === 'digitado')).toBe(kept)
  }
}, 20_000)

it('lista de serviços pendurada e sem cópia no aparelho não segura o RDO', async () => {
  vi.mocked(listServiceOptions).mockReturnValue(new Promise(() => {}))
  await open({ ...snapshot(draft), services: [withService] })
  await vi.waitFor(() => expect(view.findAllComponents(PhotoButton)).toHaveLength(1))
  expect(button('Salvar rascunho').attributes('disabled')).toBeUndefined()
})

it('cópia da obra guardada antes da permissão de foto (três itens) continua abrindo sem rede', async () => {
  await open({ ...snapshot(draft), services: [withService] })
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
  view.unmount()
  const copy = (await db.cache.get('user:rdo:org:obra'))!
  expect(copy.value).toHaveLength(4)
  await db.cache.put({ ...copy, value: (copy.value as unknown[]).slice(0, 3) })
  setOnline(false)
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('Mostrando o RDO salvo'))
  expect(view.findAllComponents(PhotoButton)).toHaveLength(1)
})

it('rede lenta com foto sendo preparada: a resposta tardia não apaga o vínculo da foto', async () => {
  await open({ ...snapshot(draft), services: [withService] })
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
  view.unmount()
  let answer!: (value: ReturnType<typeof snapshot>) => void
  vi.mocked(readReport).mockReturnValue(new Promise((resolve) => { answer = resolve }))
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('Mostrando o RDO salvo'), { timeout: 5_000 })
  const photo = view.getComponent(PhotoButton)
  photo.vm.$emit('busy', true)
  answer(snapshot({ ...draft, revision: 2 }))
  await vi.waitFor(() => expect(view.text()).toContain('mudou no servidor'))
  photo.vm.$emit('status', { kind: 'notice', text: 'ok', photoId: 'foto-1' })
  photo.vm.$emit('busy', false)
  await flushPromises()
  expect(view.get('[data-testid="rdo-fotos"]').text()).toContain('1 foto(s)')
  expect(view.findAllComponents(PhotoButton)).toHaveLength(1)
}, 15_000)

it('foto pronta durante a releitura automática (câmera aberta antes) continua vinculada ao RDO', async () => {
  await open({ ...snapshot(draft), services: [withService] })
  const photo = view.getComponent(PhotoButton)
  let answer!: (value: object) => void
  vi.mocked(readReport).mockReturnValue(new Promise((resolve) => { answer = resolve as never }))
  const calls = vi.mocked(readReport).mock.calls.length
  syncState.sentCount++
  await vi.waitFor(() => expect(vi.mocked(readReport).mock.calls.length).toBeGreaterThan(calls))
  photo.vm.$emit('busy', true)
  photo.vm.$emit('status', { kind: 'notice', text: 'ok', photoId: 'foto-1' })
  photo.vm.$emit('busy', false)
  answer({ ...snapshot(draft), services: [withService] })
  await vi.waitFor(() => expect(view.text()).not.toContain('Carregando RDO'))
  expect(view.get('[data-testid="rdo-fotos"]').text()).toContain('1 foto(s)')
})

it.each([
  ['permissão de foto', canSendPhotos],
  ['lista de serviços', listServiceOptions],
])('erro do servidor que não é recusa ao ler a %s não derruba o RDO', async (_nome, read) => {
  vi.mocked(read).mockRejectedValue({ code: 'PGRST204', message: 'coluna ausente' })
  await open({ ...snapshot(draft), services: [withService] })
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(view.find('p.error[role="alert"]').exists()).toBe(false)
  expect(view.findAllComponents(PhotoButton)).toHaveLength(1)
})

it.each([
  ['texto digitado durante a releitura automática fica', true, 'digitado'],
  ['sem edição, a releitura automática traz o valor novo', false, 'novo'],
])('%s', async (_nome, type, expected) => {
  await open(snapshot({ ...draft, occurrences_note: 'antigo' } as Report))
  const note = () => view.findAll('label').find((item) => item.text().startsWith('Ocorrências'))!.get('textarea')
  let answer!: (value: object) => void
  vi.mocked(readReport).mockReturnValue(new Promise((resolve) => { answer = resolve as never }))
  const calls = vi.mocked(readReport).mock.calls.length
  syncState.sentCount++
  await vi.waitFor(() => expect(vi.mocked(readReport).mock.calls.length).toBeGreaterThan(calls))
  // Direto no elemento: o formulário fica desabilitado durante a carga, e o setValue o ignoraria.
  if (type) { note().element.value = 'digitado'; note().element.dispatchEvent(new Event('input')) }
  answer(snapshot({ ...draft, occurrences_note: 'novo' } as Report))
  await vi.waitFor(() => expect(view.text()).not.toContain('Carregando RDO'))
  expect(note().element.value).toBe(expected)
})

it('lista de serviços que chega com a câmera aberta: o serviço inativo trava o botão, mas a foto já tirada entra', async () => {
  let arrive!: (value: never[]) => void
  vi.mocked(listServiceOptions).mockReturnValue(new Promise((resolve) => { arrive = resolve }))
  await open({ ...snapshot(draft), services: [withService] })
  const photo = view.getComponent(PhotoButton)
  arrive([])
  await vi.waitFor(() => expect(view.text()).toContain('ele não está ativo na EAP'))
  expect(view.getComponent(PhotoButton).props('disabled')).toBe(true)
  photo.vm.$emit('status', { kind: 'notice', text: 'ok', photoId: 'foto-1' })
  await flushPromises()
  expect(view.get('[data-testid="rdo-fotos"]').text()).toContain('1 foto(s)')
})

it.each([
  ['com a cópia da lista de serviços', true],
  ['sem a cópia da lista de serviços', false],
])('somente leitura %s: serviços e fotos aparecem, sem nada para editar', async (_nome, withOptions) => {
  await open({ ...snapshot(draft), services: [withService], photos: ['f1'] })
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
  view.unmount()
  if (!withOptions) await db.cache.delete('user:rdo:services:org:obra')
  enterReadOnly({ uid: 'user', email: null, expiresAtMs: Date.now() - 1, iatMs: null })
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('Alvenaria DEMONSTRATIVA'))
  await flushPromises()
  expect(view.get('[data-testid="rdo-fotos"]').text()).toContain('1 foto(s)')
  expect(view.find('p.error[role="alert"]').exists()).toBe(false)
  expect(view.findAllComponents(PhotoButton)).toHaveLength(0)
  const labels = view.findAll('button').map((item) => item.text())
  for (const label of ['Remover serviço', 'Adicionar serviço', 'Desvincular', 'Salvar rascunho', 'Fechar RDO']) expect(labels).not.toContain(label)
  expect(view.get('input[placeholder^="Ex.: 3º"]').element.closest('fieldset')!.disabled).toBe(true)
})

it('somente leitura: dia sem cópia mostra o aviso, sem formulário, e dá para voltar a um dia guardado', async () => {
  await open({ ...snapshot({ ...draft, report_date: '2020-01-02', morning_note: 'nota de hoje' } as Report), services: [withService] })
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(3))
  const history = (day: string) => view.findAll('li').find((item) => item.text().startsWith(day))!.get('button')
  // Guarda também o dia 02/01/2020.
  await history('02/01/2020').trigger('click')
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(4))
  view.unmount()
  enterReadOnly({ uid: 'user', email: null, expiresAtMs: Date.now() - 1, iatMs: null })
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('Alvenaria DEMONSTRATIVA'))

  await history('03/01/2020').trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('Este dia não está salvo neste aparelho'))
  expect(view.text()).not.toContain('Alvenaria DEMONSTRATIVA')
  expect(view.findAll('fieldset')).toHaveLength(0)
  expect(view.findAll('button').map((item) => item.text())).not.toContain('Salvar rascunho')

  await history('02/01/2020').trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('Alvenaria DEMONSTRATIVA'))
  expect(view.text()).not.toContain('Este dia não está salvo neste aparelho')
  expect(view.get('fieldset').element.disabled).toBe(true)
})

it('botões do histórico e de remover serviço dizem a qual dia e serviço se referem', async () => {
  await open(snapshot(draft))
  const labels = view.findAll('button').map((item) => item.attributes('aria-label') ?? '')
  const history = labels.filter((label) => label.startsWith('Abrir RDO de '))
  expect(history).toHaveLength(2)
  expect(new Set(history).size).toBe(2)
})

it('quantidade do efetivo acima de 100.000: avisa na tela e não entra na fila', async () => {
  vi.mocked(queueDraft).mockClear()
  await open({ ...snapshot(draft), workforce: [{ id: 'entry', role_name: 'Equipe DEMONSTRATIVA', own_or_third: 'own', quantity: 2 }] })
  const quantidade = view.get('input[type="number"]')
  expect(quantidade.attributes('max')).toBe('100000')
  await quantidade.setValue(100001)
  await save()
  expect(view.get('[role="alert"]').text()).toContain('de 0 a 100.000')
  expect(queueDraft).not.toHaveBeenCalled()
})
