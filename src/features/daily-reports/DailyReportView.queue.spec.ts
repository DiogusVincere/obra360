// A tela com a fila de verdade: o que acontece quando ela mesma já gravou desde que o RDO foi aberto. O servidor falso
// segue o banco: cada gravação sobe a revisão, base velha é recusada (40001) e repetir o mesmo envio devolve o recibo.
import 'fake-indexeddb/auto'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { db } from '@/features/offline/db'
import { flush, resetSyncForTests, setUserProvider } from '@/features/offline/sync'
import { resetTransitionForTests, runTransitionHooks } from '@/features/auth/transition'
import DailyReportView from './DailyReportView.vue'
import { queueDraft, registerRdoHandlers } from './offline'
import { addAddendum, readReport, saveDraft, type DraftInput, type Report } from './api'

vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({ beforeEach: () => () => {} }) }))
const sessionMock = vi.hoisted(() => ({ current: null as unknown as { user: { id: string } | null } }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => sessionMock.current }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: true }) }))
vi.mock('./LazyRdoPdfExport.vue', () => ({ default: { render: () => null } }))
vi.mock('./api', () => ({
  addAddendum: vi.fn(), closeReport: vi.fn(), readReport: vi.fn(), saveDraft: vi.fn(), canSendPhotos: async () => true,
  readProject: async () => ({ name: 'Obra DEMONSTRATIVA', status: 'in_progress', archived_at: null }),
  listReportDates: async () => [], listServiceOptions: async () => [],
}))

const network = { onLine: true }
type Server = {
  revision: number; visits: string; status: 'draft' | 'closed'; receipts: Map<string, number>
  addenda: { id: string; text: string }[]
}
let server: Server
let loseResponse = false
let view: VueWrapper

beforeEach(async () => {
  resetSyncForTests()
  resetTransitionForTests()
  server = { revision: 1, visits: '', status: 'draft', receipts: new Map(), addenda: [] }
  loseResponse = false
  network.onLine = true
  vi.stubGlobal('navigator', network)
  setUserProvider(async () => 'user')
  registerRdoHandlers()
  sessionMock.current = reactive({ user: { id: 'user' } })
  localStorage.clear()
  await db.cache.clear()
  await db.outbox.clear()
  vi.mocked(readReport).mockImplementation(async () => ({
    report: { id: 'rdo', revision: server.revision, status: server.status, visits_note: server.visits,
      content_hash: server.status === 'closed' ? 'hash' : null } as Report,
    workforce: [], equipment: [], services: [], photos: [],
    addenda: server.addenda.map((a) => ({ ...a, created_at: '2026-12-20T10:00:00Z' })) as never, suggestedFrom: null,
  }))
  vi.mocked(saveDraft).mockReset()
  vi.mocked(saveDraft).mockImplementation(async (input: DraftInput, op?: string) => {
    let result = server.receipts.get(op!)
    if (result === undefined) {
      if (input.revision !== server.revision) throw { code: '40001', message: 'O rascunho mudou' }
      server.visits = (input.visitsNote ?? '').trim()
      result = ++server.revision
      server.receipts.set(op!, result)
    }
    if (loseResponse) { loseResponse = false; throw new TypeError('Failed to fetch') }
    return result
  })
  vi.mocked(addAddendum).mockReset()
  vi.mocked(addAddendum).mockImplementation(async (_: string, id: string, text: string) => {
    const existing = server.addenda.find((a) => a.id === id)
    if (existing && existing.text !== text) throw { code: '42501', message: 'Identificador de adendo indisponível' }
    if (!existing) server.addenda.push({ id, text })
    if (loseResponse) { loseResponse = false; throw new TypeError('Failed to fetch') }
  })
})
afterEach(() => { view?.unmount(); resetSyncForTests(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const settle = async () => { for (let i = 0; i < 20; i++) { await flushPromises(); await new Promise((r) => setTimeout(r, 5)) } }
const field = () => view.findAll('label').find((l) => l.text().startsWith('Visitas'))!.get<HTMLTextAreaElement>('textarea')
const save = async () => {
  await view.findAll('form').find((f) => f.text().includes('Salvar rascunho'))!.trigger('submit')
  await settle()
}
const setOnline = async (value: boolean) => {
  network.onLine = value
  window.dispatchEvent(new Event(value ? 'online' : 'offline'))
  await settle()
}
const open = async () => {
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  await settle()
}
const send = async () => { await flush({ force: true }); await settle() }
const alerts = () => view.findAll('[role="alert"]').map((a) => a.text()).join(' ')
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
/** Salva sem sinal, continua escrevendo e deixa o envio subir quando o sinal volta. */
async function savedOfflineThenTyped() {
  await open()
  await setOnline(false)
  await field().setValue('Primeiro texto ')
  await save()
  await field().setValue('Primeiro texto e mais')
  await setOnline(true)
  await send()
  expect(server.visits).toBe('Primeiro texto')
}

it('salvo sem sinal, o envio sobe e salvo de novo: parte da revisão que este aparelho gravou', async () => {
  await savedOfflineThenTyped()
  await save()
  expect(alerts()).toBe('')
  expect(server.visits).toBe('Primeiro texto e mais')
})

it('outra pessoa gravou depois do envio: continua recusado', async () => {
  await savedOfflineThenTyped()
  server.revision++
  server.visits = 'De outra pessoa'
  await save()
  expect(alerts()).toContain('O RDO mudou no servidor')
  expect(server.visits).toBe('De outra pessoa')
  expect(field().element.value).toBe('Primeiro texto e mais')
})

it('outra aba deste aparelho enviou outro conteúdo: continua recusado', async () => {
  await savedOfflineThenTyped()
  await queueDraft({ id: 'rdo', revision: 2, orgId: 'org', projectId: 'obra', date: today(), morning: null, afternoon: null,
    workableMorning: null, workableAfternoon: null, morningNote: '', afternoonNote: '', noActivity: false, workforce: [],
    visitsNote: 'Da outra aba' }, false)
  await settle()
  await save()
  expect(alerts()).toContain('O RDO mudou no servidor')
  expect(server.visits).toBe('Da outra aba')
})

it('troca de conta depois do envio: o rascunho é guardado sobre a revisão que este aparelho gravou', async () => {
  await savedOfflineThenTyped()
  network.onLine = false
  await runTransitionHooks('user')
  expect(await db.outbox.toArray()).toMatchObject([{ payload: { revision: 2, visitsNote: 'Primeiro texto e mais' } }])
})

it('sinal fraco: com o envio anterior em curso, o texto novo entra como segundo envio e sobe depois do primeiro', async () => {
  await open()
  loseResponse = true
  await field().setValue('Primeiro texto')
  await save()
  await field().setValue('Primeiro texto e mais')
  await save()
  expect(alerts()).toBe('')
  await send()
  expect(alerts()).toBe('')
  expect(await db.outbox.count()).toBe(0)
  expect(server.visits).toBe('Primeiro texto e mais')
})

it('primeiro envio recusado com a edição mais nova encadeada atrás: Recuperar traz o texto mais novo e, salvo, sobra um envio só', async () => {
  await open()
  await setOnline(false)
  await field().setValue('Primeiro texto')
  await save()
  // O primeiro envio já começou (saiu do aparelho uma vez): a edição seguinte vai encadeada atrás dele.
  await db.outbox.toCollection().modify((op) => { (op.payload as { started?: true }).started = true })
  await field().setValue('Primeiro texto e mais')
  await save()
  expect(await db.outbox.count()).toBe(2)
  // Outra pessoa gravou o RDO no servidor: o primeiro envio é recusado e o encadeado fica bloqueado atrás dele.
  server.revision++
  server.visits = 'De outra pessoa'
  await setOnline(true)
  await send()
  expect(view.text()).toContain('Dados locais do envio recusado')
  expect(view.text()).toContain('edição mais recente')
  const recover = view.findAll('button').find((button) => button.text() === 'Recuperar para revisar')
  expect(recover).toBeTruthy()
  await recover!.trigger('click')
  await settle()
  // O texto recuperado é o do encadeado (mais novo), não o do primeiro.
  expect(field().element.value).toBe('Primeiro texto e mais')
  await save()
  expect(alerts()).toBe('')
  expect(await db.outbox.count()).toBe(0)
  expect(server.visits).toBe('Primeiro texto e mais')
})

it('descartar o recusado com edição mais nova atrás: o aviso diz que ela continua guardada', async () => {
  await open()
  await setOnline(false)
  await field().setValue('Primeiro texto')
  await save()
  await db.outbox.toCollection().modify((op) => { (op.payload as { started?: true }).started = true })
  await field().setValue('Primeiro texto e mais')
  await save()
  server.revision++
  await setOnline(true)
  await send()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await view.findAll('button').find((button) => button.text() === 'Descartar dados locais')!.trigger('click')
  expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('continua guardada'))
  // Nada foi apagado: o usuário disse não.
  expect(await db.outbox.count()).toBe(2)
})

const addendumForm = () => view.findAll('form').find((f) => f.text().toLowerCase().includes('adendo'))!
const addendumText = () => addendumForm().get<HTMLTextAreaElement>('textarea')
const register = async () => { await addendumForm().trigger('submit'); await settle() }

it('adendo que já entrou sem a resposta: avisa, mostra na lista, mantém o digitado e libera o complemento', async () => {
  server.status = 'closed'
  await open()
  loseResponse = true
  await addendumText().setValue('Primeira versão')
  await register()
  await addendumText().setValue('Primeira versão, completada')
  await register()
  expect(alerts()).toContain('O texto anterior já foi registrado')
  expect(view.text()).toContain('Primeira versão')
  expect(addendumText().element.value).toBe('Primeira versão, completada')
  expect(server.addenda).toHaveLength(1)

  await addendumText().setValue('completada')
  await register()
  expect(server.addenda.map((a) => a.text)).toEqual(['Primeira versão', 'completada'])
})

it('recusa do adendo que não entrou segue como antes, com o mesmo identificador', async () => {
  server.status = 'closed'
  await open()
  vi.mocked(addAddendum).mockRejectedValueOnce({ code: '23514', message: 'Adendo exige RDO fechado' })
  await addendumText().setValue('Texto')
  await register()
  expect(alerts()).toContain('Adendo exige RDO fechado')
  await register()
  const ids = vi.mocked(addAddendum).mock.calls.map((call) => call[1])
  expect(ids[1]).toBe(ids[0])
})

/** Outra aba deste aparelho deixa um envio na fila, ainda não mandado. */
async function otherTabQueues(revision: number) {
  await queueDraft({ id: 'rdo', revision, orgId: 'org', projectId: 'obra', date: today(), morning: null, afternoon: null,
    workableMorning: null, workableAfternoon: null, morningNote: '', afternoonNote: '', noActivity: false, workforce: [],
    visitsNote: 'Da outra aba' }, false)
  await settle()
}
const pendingVisits = async () => (await db.outbox.toArray()).map((op) => (op.payload as DraftInput).visitsNote)

it.each([['depois do envio desta tela', true], ['com a mesma base', false]])(
  'envio pendente de outra aba (%s): salvar aqui não troca o texto dela', async (_, sentBefore) => {
    if (sentBefore) await savedOfflineThenTyped()
    else {
      await open()
      await field().setValue('Primeiro texto e mais')
    }
    await setOnline(false)
    await otherTabQueues(sentBefore ? 2 : 1)
    await save()
    expect(alerts()).toContain('Resolva o envio anterior do RDO')
    expect(await pendingVisits()).toEqual(['Da outra aba'])
    expect(field().element.value).toBe('Primeiro texto e mais')
  })

it('troca de conta com envio pendente de outra aba: o dela fica', async () => {
  await savedOfflineThenTyped()
  await setOnline(false)
  await otherTabQueues(2)
  await runTransitionHooks('user')
  // O envio da outra aba segue intacto; o que estava na tela não some: fica guardado como dado local com erro.
  const ops = await db.outbox.orderBy('op_id').toArray()
  expect(ops.map((op) => [op.status, (op.payload as DraftInput).visitsNote])).toEqual([
    ['pending', 'Da outra aba'], ['error', 'Primeiro texto e mais'],
  ])
})

/** Duas obras no servidor: a "outra" tem a própria revisão e nenhum adendo. */
function withOtherProject() {
  const single = vi.mocked(readReport).getMockImplementation()!
  vi.mocked(readReport).mockImplementation((async (...args: Parameters<typeof single>) => {
    const data = await single(...args)
    if (args[1] !== 'outra') return data
    return { ...data, addenda: [], report: { ...data.report!, id: 'rdo-outra', revision: 9, visits_note: '' } }
  }) as never)
}

it('obra trocada enquanto a revisão era conferida: a tela nova não recebe a revisão da anterior', async () => {
  withOtherProject()
  // A primeira obra está numa revisão maior que a da outra.
  server.revision = 20
  await open()
  await field().setValue('Texto da primeira obra')
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const get = db.cache.get.bind(db.cache)
  vi.spyOn(db.cache, 'get').mockImplementationOnce((async (key: string) => { await gate; return get(key) }) as never)
  await view.findAll('form').find((f) => f.text().includes('Salvar rascunho'))!.trigger('submit')
  await view.setProps({ projectId: 'outra' })
  await settle()
  release()
  await settle()
  await field().setValue('Texto da outra obra')
  await save()
  expect(vi.mocked(saveDraft).mock.calls.at(-1)![0]).toMatchObject({ projectId: 'outra', revision: 9 })
})

it('obra trocada enquanto o adendo era conferido: a lista da anterior não entra na tela nova', async () => {
  withOtherProject()
  server.status = 'closed'
  server.addenda = []
  await open()
  loseResponse = true
  await addendumText().setValue('Adendo da primeira obra')
  await register()
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const reread = vi.mocked(readReport).getMockImplementation()!
  vi.mocked(readReport).mockImplementationOnce((async (...args: Parameters<typeof reread>) => { await gate; return reread(...args) }) as never)
  await addendumText().setValue('Adendo da primeira obra, completado')
  await addendumForm().trigger('submit')
  await settle()
  await view.setProps({ projectId: 'outra' })
  await settle()
  release()
  await settle()
  expect(view.text()).not.toContain('Adendo da primeira obra')
  expect(alerts()).not.toContain('já foi registrado')
})

/** Resposta perdida, saída da conta e volta: a tela remonta e o texto guardado volta. */
async function leaveAndComeBack() {
  await runTransitionHooks('user')
  view.unmount()
  resetTransitionForTests()
  await open()
}

it('adendo com resposta perdida, saída da conta e volta: reenviar o mesmo texto não duplica', async () => {
  server.status = 'closed'
  await open()
  loseResponse = true
  await addendumText().setValue('Texto do adendo')
  await register()
  expect(server.addenda).toHaveLength(1)
  const firstId = vi.mocked(addAddendum).mock.calls[0]![1]
  await leaveAndComeBack()
  expect(addendumText().element.value).toBe('Texto do adendo')
  await register()
  // O segundo envio aconteceu, com o mesmo identificador, e a tela confirmou.
  expect(vi.mocked(addAddendum).mock.calls).toHaveLength(2)
  expect(vi.mocked(addAddendum).mock.calls[1]![1]).toBe(firstId)
  expect(view.text()).toContain('Adendo registrado.')
  expect(server.addenda.map((a) => a.text)).toEqual(['Texto do adendo'])
})

it('aba com o campo do adendo vazio não apaga o texto guardado por outra aba', async () => {
  server.status = 'closed'
  await open()
  const key = 'obra360.rdoAddendum:user:rdo'
  localStorage.setItem(key, JSON.stringify({ text: 'Da outra aba', id: 'id-da-outra-aba' }))
  await runTransitionHooks('user')
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ text: 'Da outra aba', id: 'id-da-outra-aba' })
})

it('adendo com resposta perdida, saída e volta com o texto completado: cai no aviso do texto já registrado', async () => {
  server.status = 'closed'
  await open()
  loseResponse = true
  await addendumText().setValue('Texto do adendo')
  await register()
  await leaveAndComeBack()
  await addendumText().setValue('Texto do adendo, completado')
  await register()
  expect(alerts()).toContain('O texto anterior já foi registrado')
  expect(server.addenda).toHaveLength(1)
})

it('texto guardado por uma versão anterior, só o texto, volta e é enviado com identificador novo', async () => {
  server.status = 'closed'
  localStorage.setItem('obra360.rdoAddendum:user:rdo', 'Texto antigo')
  await open()
  expect(addendumText().element.value).toBe('Texto antigo')
  await register()
  expect(server.addenda.map((a) => a.text)).toEqual(['Texto antigo'])
})

it('troca de conta com uma linha do efetivo acima de 100.000: a linha continua no rascunho guardado', async () => {
  await open()
  await setOnline(false)
  await view.findAll('button').find((b) => b.text() === 'Adicionar função')!.trigger('click')
  await view.get('input[type="number"]').setValue(150000)
  await view.findAll('label').find((l) => l.text().startsWith('Função'))!.get('input').setValue('Equipe DEMONSTRATIVA')
  await runTransitionHooks('user')
  expect(await db.outbox.toArray()).toMatchObject([{ payload: { workforce: [{ role_name: 'Equipe DEMONSTRATIVA', quantity: 150000 }] } }])
})

it('linhas do efetivo e do equipamento têm nome para o leitor de tela e o foco não se perde ao remover', async () => {
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } }, attachTo: document.body })
  await settle()
  const click = (label: string) => view.findAll('button').find((b) => b.text() === label)!.trigger('click')
  await click('Adicionar função')
  await click('Adicionar função')
  const rows = () => view.findAll('[data-row="workforce"]')
  await rows()[0]!.get('input').setValue('Pedreiro')
  await rows()[1]!.get('input').setValue('Servente')
  expect(rows().map((r) => r.attributes('aria-label'))).toEqual(['Efetivo, linha 1: Pedreiro', 'Efetivo, linha 2: Servente'])
  expect(rows()[0]!.get('button').attributes('aria-label')).toBe('Remover linha 1 do efetivo: Pedreiro')

  await rows()[0]!.get('button').trigger('click')
  await settle()
  // A linha que ocupou o lugar recebe o foco.
  expect(rows()).toHaveLength(1)
  expect(document.activeElement).toBe(rows()[0]!.get('input').element)
  await rows()[0]!.get('button').trigger('click')
  await settle()
  // Sem linhas, o foco vai para "Adicionar função".
  expect(rows()).toHaveLength(0)
  expect(document.activeElement?.id).toBe('rdo-add-workforce')

  await click('Adicionar equipamento')
  const equipment = view.get('[data-row="equipment"]')
  await equipment.get('input').setValue('Betoneira')
  expect(equipment.attributes('aria-label')).toBe('Equipamento, linha 1: Betoneira')
  await equipment.get('button').trigger('click')
  await settle()
  expect(document.activeElement?.id).toBe('rdo-add-equipment')
})
