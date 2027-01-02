import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '@/features/offline/db'
import { discard, enqueue, flush, freezeSubmissions, resetSyncForTests, setUserProvider } from '@/features/offline/sync'
import { saveDraft, type DraftInput } from './api'
import { chainedAfter, confirmedDraft, discardQuestion, ownRevision, pendingDraft, persistDraftForOwner, queueDraft, RDO_DRAFT_OP, RDO_SIDES_OP, registerRdoHandlers } from './offline'

vi.mock('./api', () => ({ saveDraft: vi.fn() }))

const network = { onLine: false }
const draft: DraftInput = {
  id: 'rdo', date: '2026-11-03', orgId: 'org', projectId: 'obra', revision: 1,
  morning: 'sun', afternoon: 'rain', workableMorning: true, workableAfternoon: false,
  morningNote: '', afternoonNote: 'Chuva na obra', noActivity: false,
  workforce: [{ id: 'entry', role_name: 'Equipe DEMONSTRATIVA', own_or_third: 'own', quantity: 2 }],
}
const newer = { ...draft, workforce: draft.workforce.map((entry) => ({ ...entry, quantity: 4 })) }
const stored = () => pendingDraft('user', draft.orgId, draft.projectId, draft.date)
const confirmed = (user = 'user') => confirmedDraft(user, draft.orgId, draft.projectId, draft.date)

beforeEach(async () => {
  resetSyncForTests()
  vi.mocked(saveDraft).mockReset()
  network.onLine = false
  vi.stubGlobal('navigator', network)
  setUserProvider(async () => 'user')
  registerRdoHandlers()
  await db.outbox.clear()
  await db.cache.clear()
})

afterEach(() => {
  resetSyncForTests()
  vi.unstubAllGlobals()
})

it('coalesce gravações offline sobre a revisão base e guarda a revisão confirmada após o envio', async () => {
  expect(await queueDraft(draft, false)).toBe('queued')
  const first = (await db.outbox.toArray())[0]
  expect(await queueDraft(newer, false)).toBe('queued')
  expect(await db.outbox.count()).toBe(1)
  expect(await stored()).toMatchObject(newer)
  expect(saveDraft).not.toHaveBeenCalled()

  network.onLine = true
  vi.mocked(saveDraft).mockResolvedValue(2)
  await flush({ force: true })
  expect(saveDraft).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(newer), first?.op_id, expect.any(AbortSignal))
  expect(await stored()).toBeUndefined()
  expect(await confirmed()).toMatchObject({ ...newer, revision: 2 })
  expect(await confirmed('outra-pessoa')).toBeUndefined()
})

it('servidor gravou e a cópia de confirmação falha (aparelho sem espaço): o envio sai da fila mesmo assim', async () => {
  expect(await queueDraft(newer, false)).toBe('queued')
  network.onLine = true
  vi.mocked(saveDraft).mockResolvedValue(2)
  const put = vi.spyOn(db.cache, 'put').mockRejectedValueOnce(new DOMException('Sem espaço', 'QuotaExceededError'))
  await flush({ force: true })
  put.mockRestore()
  expect(await db.outbox.count()).toBe(0)
  expect(await confirmed()).toBeUndefined()
  // Sem a cópia, a revisão seguinte é a que a tela carregou: o servidor recusa por conflito (40001), sem sobrescrever.
  expect(await ownRevision('user', newer)).toBe(1)
})

it('envia equipamentos e anotações novos e guarda a confirmação sem espaços nas pontas', async () => {
  const complete: DraftInput = { ...draft, equipment: [{ id: 'eq', role_name: ' Betoneira DEMONSTRATIVA ', own_or_third: 'third', quantity: 1 }],
    materialsNote: ' Cimento DEMONSTRATIVO ', visitsNote: '', occurrencesNote: '', pendingNote: '', nextDayPlan: 'Concretar DEMONSTRATIVO' }
  expect(await queueDraft(complete, false)).toBe('queued')
  network.onLine = true
  vi.mocked(saveDraft).mockResolvedValue(2)
  await flush({ force: true })
  expect(saveDraft).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    equipment: complete.equipment, materialsNote: ' Cimento DEMONSTRATIVO ', nextDayPlan: 'Concretar DEMONSTRATIVO',
  }), expect.any(String), expect.any(AbortSignal))
  expect(await confirmed()).toMatchObject({ revision: 2, materialsNote: 'Cimento DEMONSTRATIVO',
    equipment: [{ id: 'eq', role_name: 'Betoneira DEMONSTRATIVA' }] })
})

it('mantém válida uma operação antiga da fila sem equipamentos nem anotações', async () => {
  await enqueue({ type: RDO_DRAFT_OP, org_id: draft.orgId, project_id: draft.projectId, target_id: draft.id, label: 'RDO',
    payload: { ...draft, confirmedBase: true } }, 'user')
  network.onLine = true
  vi.mocked(saveDraft).mockResolvedValue(2)
  await flush({ force: true })
  const sent = vi.mocked(saveDraft).mock.calls[0]?.[0]
  expect(sent).toBeDefined()
  expect(sent).not.toHaveProperty('equipment')
  expect(sent).not.toHaveProperty('materialsNote')
  expect(await confirmed()).toMatchObject({ revision: 2 })
  expect(await confirmed()).not.toHaveProperty('equipment')
})

it('preserva o conteúdo e a chave de uma tentativa com resposta perdida e leva a edição nova em seguida', async () => {
  network.onLine = true
  vi.mocked(saveDraft).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(2).mockResolvedValueOnce(3)
  expect(await queueDraft(draft, false)).toBe('queued')
  // A edição nova não é recusada: entra como segundo envio, depois do primeiro.
  expect(await queueDraft(newer, false)).toBe('sent')
  expect(saveDraft).toHaveBeenCalledTimes(3)
  const [first, retry, second] = vi.mocked(saveDraft).mock.calls
  expect(retry).toEqual([expect.objectContaining(draft), first?.[1], expect.any(AbortSignal)])
  // A revisão do segundo envio é a que o servidor confirmou no primeiro, não a que a tela tinha.
  expect(second?.[0]).toMatchObject({ ...newer, revision: 2 })
  expect(second?.[1]).not.toBe(first?.[1])
  expect(await db.outbox.count()).toBe(0)
  expect(await confirmed()).toMatchObject({ ...newer, revision: 3 })
})

it('edição nova com envio já iniciado fica na fila como segundo envio e as seguintes se juntam a ele', async () => {
  network.onLine = false
  expect(await queueDraft(draft, false)).toBe('queued')
  await db.outbox.toCollection().modify((op) => { (op.payload as { started?: true }).started = true })
  const newest = { ...draft, workforce: draft.workforce.map((entry) => ({ ...entry, quantity: 6 })) }
  expect(await queueDraft(newer, false)).toBe('queued')
  expect(await queueDraft(newest, false)).toBe('queued')
  const ops = await db.outbox.orderBy('op_id').toArray()
  expect(ops).toHaveLength(2)
  expect(ops[0]?.payload).toMatchObject({ ...draft, started: true })
  expect(ops[1]?.payload).toMatchObject({ ...newest, chained: true })
  expect(await stored()).toMatchObject(newest)
})

it('segundo envio sem revisão confirmada do primeiro vira erro com os dados guardados, sem sobrescrever o servidor', async () => {
  network.onLine = true
  vi.mocked(saveDraft).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(2)
  expect(await queueDraft(draft, false)).toBe('queued')
  const put = vi.spyOn(db.cache, 'put').mockRejectedValueOnce(new DOMException('Sem espaço', 'QuotaExceededError'))
  await expect(queueDraft(newer, false)).rejects.toMatchObject({ status: 409 })
  put.mockRestore()
  expect(saveDraft).toHaveBeenCalledTimes(2)
  expect(await db.outbox.toArray()).toMatchObject([{ status: 'error', payload: { ...newer, chained: true } }])
})

it('troca de conta com envio em andamento: a edição nova fica guardada e o envio em andamento não muda', async () => {
  network.onLine = false
  expect(await queueDraft(draft, false)).toBe('queued')
  await db.outbox.toCollection().modify((op) => { (op.payload as { started?: true }).started = true })
  expect(await persistDraftForOwner('user', newer, false)).toBe(true)
  expect(await db.outbox.count()).toBe(2)
})

// Envio A recusado (erro) com a edição mais nova B encadeada atrás dele.
async function refusedWithNewer() {
  network.onLine = false
  expect(await queueDraft(draft, false)).toBe('queued')
  await db.outbox.toCollection().modify((op) => { (op.payload as { started?: true }).started = true })
  expect(await queueDraft(newer, false)).toBe('queued')
  const [a, b] = await db.outbox.orderBy('op_id').toArray()
  await db.outbox.update(a!.op_id, { status: 'error', last_error: 'O RDO mudou no servidor.' })
  return { a: a!.op_id, b: b!.op_id }
}

it('recusado com edição encadeada na fila: recuperar traz o texto mais novo e, salvo, sobra um envio só', async () => {
  const { a, b } = await refusedWithNewer()
  const [failed] = await db.outbox.where('op_id').equals(a).toArray()
  const queued = await db.outbox.toArray()
  expect(chainedAfter(queued, failed!).map((op) => op.op_id)).toEqual([b])
  // A tela recuperou o texto de B (newer) e o salva por cima do recusado.
  const recovered = { ...newer, revision: 5, visitsNote: 'revisado' }
  expect(await queueDraft(recovered, false, a, undefined, { ids: [b], content: newer })).toBe('queued')
  const rows = await db.outbox.toArray()
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ status: 'pending', payload: { revision: 5, visitsNote: 'revisado' } })
  expect(rows[0]?.payload).not.toHaveProperty('chained')
})

it('a edição encadeada que mudou depois de recuperada não é apagada: o salvamento é recusado', async () => {
  const { a, b } = await refusedWithNewer()
  const other = { ...newer, workforce: newer.workforce.map((entry) => ({ ...entry, quantity: 9 })) }
  await expect(queueDraft({ ...newer, revision: 5 }, false, a, undefined, { ids: [b], content: other })).rejects.toMatchObject({ status: 409 })
  expect((await db.outbox.toArray()).map((op) => op.op_id).sort()).toEqual([a, b].sort())
})

it('descartar o recusado avisa que a edição mais nova continua guardada; e ela vira erro com o texto, nunca some', async () => {
  const { a, b } = await refusedWithNewer()
  expect(discardQuestion(true)).toContain('continua guardada')
  expect(discardQuestion(false)).not.toContain('continua guardada')
  network.onLine = true
  await discard(a)
  // Sem o envio anterior confirmado, a edição mais nova não é enviada às cegas: fica como erro, com o texto.
  expect(vi.mocked(saveDraft)).not.toHaveBeenCalled()
  expect(await db.outbox.get(b)).toMatchObject({ status: 'error', payload: { ...newer, chained: true } })
})

it('edição que não cabe na fila não some em silêncio: fica como dado local com erro', async () => {
  network.onLine = false
  expect(await queueDraft(draft, false)).toBe('queued')
  const [pending] = await db.outbox.toArray()
  await db.outbox.update(pending!.op_id, { status: 'error', last_error: 'recusado' })
  // Gravada numa escrita só, já como erro: nenhuma atualização depois da criação.
  const update = vi.spyOn(db.outbox, 'update')
  expect(await persistDraftForOwner('user', newer, false)).toBe(true)
  expect(update).not.toHaveBeenCalled()
  const rows = await db.outbox.orderBy('op_id').toArray()
  expect(rows).toHaveLength(2)
  expect(rows[1]).toMatchObject({ status: 'error', payload: newer })
  expect(rows[1]?.last_error).toMatch(/guardad/i)
})

it('mantém a edição rejeitada na fila para recuperação explícita', async () => {
  network.onLine = true
  vi.mocked(saveDraft).mockRejectedValueOnce({ code: '40001' })
  await expect(queueDraft(draft, false)).rejects.toMatchObject({ status: 409 })
  const [rejected] = await db.outbox.toArray()
  expect(rejected).toMatchObject({ status: 'error', payload: draft })
  await expect(queueDraft(newer, false)).rejects.toMatchObject({ status: 409 })
  expect(await confirmed()).toBeUndefined()
})

it('descartar o primeiro envio legado não autoriza uma revisão especulativa seguinte', async () => {
  const previous = { type: RDO_DRAFT_OP, org_id: draft.orgId, project_id: draft.projectId, target_id: draft.id, label: 'RDO' }
  const first = await enqueue({ ...previous, payload: draft }, 'user', 1000)
  const speculative = { ...newer, revision: 2 }
  const second = await enqueue({ ...previous, payload: speculative }, 'user', 2000)
  network.onLine = true
  await flush({ force: true })
  await discard(first.op_id)
  expect(saveDraft).not.toHaveBeenCalled()
  expect(await db.outbox.get(second.op_id)).toMatchObject({ status: 'error', payload: speculative })
})

it('troca de conta obrigatória: a edição fora da fila é guardada sob o dono A, mesmo congelado, sem enviar', async () => {
  setUserProvider(async () => 'outra-pessoa')
  freezeSubmissions()
  expect(await persistDraftForOwner('user', draft, false)).toBe(true)
  expect(await stored()).toMatchObject({ id: 'rdo' })
  expect(vi.mocked(saveDraft)).not.toHaveBeenCalled()
  expect((await db.outbox.toArray()).every((o) => o.user_id === 'user')).toBe(true)
})

it('rascunho com serviços ou fotos usa o tipo próprio, inclusive sobre um envio pendente antigo, sem perder as listas', async () => {
  expect(await queueDraft(draft, false)).toBe('queued')
  expect((await db.outbox.toArray())[0]?.type).toBe(RDO_DRAFT_OP)
  expect(await queueDraft({ ...draft, services: [], photos: ['foto-1'] }, false)).toBe('queued')
  expect(await db.outbox.toArray()).toMatchObject([{ type: RDO_SIDES_OP, payload: { photos: ['foto-1'] } }])
  // Salvamento posterior sem as listas (ex.: troca de conta) não as tira do envio pendente.
  expect(await queueDraft(newer, false)).toBe('queued')
  expect(await db.outbox.toArray()).toMatchObject([{ type: RDO_SIDES_OP, payload: { photos: ['foto-1'] } }])
  network.onLine = true
  vi.mocked(saveDraft).mockResolvedValue(2)
  await flush({ force: true })
  expect(saveDraft).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ photos: ['foto-1'] }), expect.any(String), expect.any(AbortSignal))
})

// Rascunho recusado que a pessoa revisou: o novo entra e o antigo sai na mesma transação.
async function refused(status: 'error' | 'pending' = 'error') {
  await queueDraft(draft, false)
  const [op] = await db.outbox.toArray()
  await db.outbox.update(op!.op_id, { status })
  return op!.op_id
}
const rows = () => db.outbox.toArray()

it('salvar o rascunho revisado deixa só o novo na fila', async () => {
  const old = await refused()
  expect(await queueDraft(newer, false, old)).toBe('queued')
  expect(await rows()).toMatchObject([{ status: 'pending', payload: { workforce: [{ quantity: 4 }] } }])
  expect((await rows())[0]!.op_id).not.toBe(old)
})

it('falha ao gravar o novo mantém o recusado na fila', async () => {
  const old = await refused()
  vi.spyOn(db.outbox, 'add').mockRejectedValueOnce(new Error('sem espaço'))
  await expect(queueDraft(newer, false, old)).rejects.toThrow('sem espaço')
  expect(await rows()).toMatchObject([{ op_id: old, status: 'error', payload: { workforce: [{ quantity: 2 }] } }])
})

it('envio que outra aba mandou de novo não é apagado nem coberto', async () => {
  const old = await refused('pending')
  await expect(queueDraft(newer, false, old)).rejects.toThrow('Resolva o envio anterior do RDO')
  expect(await rows()).toMatchObject([{ op_id: old, payload: { workforce: [{ quantity: 2 }] } }])
})

it('envio que outra aba já tirou da fila: o revisado é gravado normalmente', async () => {
  expect(await queueDraft(newer, false, 'sumiu')).toBe('queued')
  expect(await rows()).toHaveLength(1)
})

it('troca de conta durante a revisão guarda o novo no lugar do recusado', async () => {
  const old = await refused()
  expect(await persistDraftForOwner('user', newer, false, old)).toBe(true)
  expect(await rows()).toMatchObject([{ status: 'pending', payload: { workforce: [{ quantity: 4 }] } }])
  expect(await rows()).toHaveLength(1)
})

it('app que não conhece o tipo novo mantém o envio na fila com o conteúdo, sem enviar', async () => {
  expect(await queueDraft({ ...draft, services: [], photos: ['foto-1'] }, false)).toBe('queued')
  resetSyncForTests()
  setUserProvider(async () => 'user')
  network.onLine = true
  await flush({ force: true })
  expect(saveDraft).not.toHaveBeenCalled()
  expect(await db.outbox.toArray()).toMatchObject([{ type: RDO_SIDES_OP, status: 'error', payload: { photos: ['foto-1'] } }])
})
