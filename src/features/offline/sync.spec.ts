import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, OfflineDb } from './db'
import { cachedRead } from './cache'
import { pinnedUser, setExpectedUser } from '@/services/pinnedUser'
import { discard, enqueue, FLUSH_LOCK, flush, enqueueAs, freezeSubmissions, registerHandler, resetSyncForTests, resetSyncState, retry, SESSION_WAIT, setUserProvider, submit, syncState } from './sync'

const offline = { code: '', message: 'TypeError: Failed to fetch' }
const rejected = { code: '23514', message: 'Transição de status inválida' }
const op = (label: string) => ({ type: 't', payload: { label }, org_id: 'org', label })

let user: string | null = 'u1'
beforeEach(async () => {
  resetSyncForTests()
  user = 'u1'
  setUserProvider(async () => user)
  await db.outbox.clear()
  await db.files.clear()
  await db.cache.clear()
})
afterEach(() => vi.useRealTimers())

describe('fila offline', () => {
  it('com rede envia na hora e esvazia a fila', async () => {
    const seen: string[] = []
    registerHandler('t', async (_p, o) => { seen.push(o.op_id) })
    expect(await submit(op('a'))).toBe('sent')
    expect(await db.outbox.count()).toBe(0)
    expect(seen).toHaveLength(1)
    expect(syncState.sentCount).toBe(1)
    expect(syncState.lastSent).toEqual({ type: 't', target_id: null })
  })

  it('sem rede salva no aparelho e reenvia depois com o mesmo op_id', async () => {
    const seen: string[] = []
    let fail = true
    registerHandler('t', async (_p, o) => { seen.push(o.op_id); if (fail) throw offline })
    expect(await submit(op('a'))).toBe('queued')
    const saved = (await db.outbox.toArray())[0]
    expect(saved?.attempts).toBe(1)
    expect(saved?.next_attempt_at).toBeGreaterThan(Date.now())
    fail = false
    await flush({ force: true })
    expect(await db.outbox.count()).toBe(0)
    expect(seen).toEqual([saved?.op_id, saved?.op_id])
  })

  it('recusa do servidor com o usuário presente sobe o erro e não fica na fila', async () => {
    registerHandler('t', async () => { throw rejected })
    await expect(submit(op('a'))).rejects.toEqual(rejected)
    expect(await db.outbox.count()).toBe(0)
  })

  it.each([[true, 1], [false, 0]])('keepRejected decidido na hora da recusa (%s): fica na fila como erro ou sai', async (keep, left) => {
    registerHandler('t', async () => { throw rejected })
    let decided = !keep
    const pending = submit(op('a'), undefined, { keepRejected: () => decided })
    decided = keep
    await expect(pending).rejects.toEqual(rejected)
    expect(await db.outbox.count()).toBe(left)
    if (left) expect((await db.outbox.toArray())[0]!.status).toBe('error')
  })

  it('relógio que volta entre dois lançamentos não põe o segundo na frente do primeiro', async () => {
    const seen: string[] = []
    let fail = true
    registerHandler('t', async (p) => { if (fail) throw offline; seen.push((p as { label: string }).label) })
    const at = Date.parse('2026-12-24T12:00:00Z')
    await enqueueAs(op('30%'), 'u1', at)
    // Acerto automático da hora: o aparelho voltou 5 minutos antes do segundo lançamento.
    const second = await enqueueAs(op('50%'), 'u1', at - 5 * 60_000)
    expect(second.created_at_device).toBe(new Date(at - 5 * 60_000).toISOString())
    // O op_id que vem pronto (foto) não muda.
    expect((await enqueueAs({ ...op('foto'), op_id: '00000000-0000-7000-8000-000000000001' }, 'u1', at)).op_id)
      .toBe('00000000-0000-7000-8000-000000000001')
    await db.outbox.filter((o) => o.label === 'foto').delete()
    fail = false
    await flush({ force: true })
    expect(seen).toEqual(['30%', '50%'])
  })

  it('servidor aceitou e o aparelho falha ao tirar da fila: fica pendente, nunca recusado', async () => {
    let sent = 0
    registerHandler('t', async () => { sent++ })
    await enqueueAs(op('a'), 'u1')
    const del = vi.spyOn(db.outbox, 'delete').mockRejectedValueOnce(new DOMException('Sem espaço', 'QuotaExceededError'))
    const wait = vi.spyOn(globalThis, 'setTimeout')
    await flush({ force: true })
    del.mockRestore()
    expect((await db.outbox.toArray())[0]?.status).toBe('pending')
    // Nova tentativa só no teto de 5 min, não a cada 2 s com o aparelho cheio.
    expect(wait.mock.calls.map(([, ms]) => ms)).toContain(5 * 60_000)
    expect(wait.mock.calls.map(([, ms]) => ms)).not.toContain(2000)
    wait.mockRestore()
    await flush({ force: true })
    expect(await db.outbox.count()).toBe(0)
    expect(sent).toBe(2)
  })

  it('falha do aparelho no envio depois de guardar: submit diz "na fila", não "nada foi guardado"', async () => {
    registerHandler('t', async () => { throw offline })
    const update = vi.spyOn(db.outbox, 'update').mockRejectedValueOnce(new DOMException('Sem espaço', 'QuotaExceededError'))
    expect(await submit(op('a'))).toBe('queued')
    update.mockRestore()
    expect(await db.outbox.count()).toBe(1)
  })

  it('mantém a ordem: nada passa na frente de um envio pendente', async () => {
    const sent: string[] = []
    let fail = true
    registerHandler('t', async (p) => { if (fail) throw offline; sent.push((p as { label: string }).label) })
    expect(await submit(op('30%'))).toBe('queued')
    expect(await submit(op('50%'))).toBe('queued')
    fail = false
    await flush({ force: true })
    expect(sent).toEqual(['30%', '50%'])
  })

  it('sem force, o 30% esperando nova tentativa segura o 50% pronto', async () => {
    const sent: string[] = []
    registerHandler('t', async (p) => { sent.push((p as { label: string }).label) })
    const first = await enqueueAs(op('30%'), 'u1')
    await enqueueAs(op('50%'), 'u1')
    await db.outbox.update(first.op_id, { attempts: 1, next_attempt_at: Date.now() + 60_000 })
    await flush()
    expect(sent).toEqual([])
    expect(await db.outbox.count()).toBe(2)
    await flush({ force: true })
    expect(sent).toEqual(['30%', '50%'])
  })

  it('não respeita a espera sem force; com force envia', async () => {
    let calls = 0
    registerHandler('t', async () => { calls++; throw offline })
    await submit(op('a'))
    await flush()
    expect(calls).toBe(1)
    await flush({ force: true })
    expect(calls).toBe(2)
  })

  it('sessão expirada guarda a fila sem gastar tentativa', async () => {
    registerHandler('t', async () => { throw { code: 'PGRST303', message: 'JWT expired' } })
    expect(await submit(op('a'))).toBe('queued')
    expect(syncState.sessionExpired).toBe(true)
    expect((await db.outbox.toArray())[0]?.attempts).toBe(0)
  })

  it('recusa em segundo plano vira "erro"; tentar de novo reenvia, descartar remove', async () => {
    let mode: 'rejected' | 'ok' = 'rejected'
    registerHandler('t', async () => { if (mode === 'rejected') throw rejected })
    const queued = await enqueue(op('a'), 'u1')
    await flush()
    expect((await db.outbox.get(queued.op_id))?.status).toBe('error')
    expect((await db.outbox.get(queued.op_id))?.last_error).toBe(rejected.message)
    mode = 'ok'
    await retry(queued.op_id)
    expect(await db.outbox.count()).toBe(0)

    mode = 'rejected'
    const other = await enqueue(op('b'), 'u1')
    await flush()
    await discard(other.op_id)
    expect(await db.outbox.count()).toBe(0)
  })

  it('envio recusado segura os seguintes do mesmo item, não os de outro item', async () => {
    const sent: string[] = []
    let rejectFirst = true
    registerHandler('t', async (p) => {
      const label = (p as { label: string }).label
      if (label === 'S 60%' && rejectFirst) throw rejected
      sent.push(label)
    })
    const t = Date.now()
    const first = await enqueue({ ...op('S 60%'), target_id: 'S' }, 'u1', t)
    await enqueue({ ...op('S 80%'), target_id: 'S' }, 'u1', t + 1)
    await enqueue({ ...op('R 10%'), target_id: 'R' }, 'u1', t + 2)
    await flush({ force: true })
    expect(sent).toEqual(['R 10%'])
    expect((await db.outbox.get(first.op_id))?.status).toBe('error')
    rejectFirst = false
    await retry(first.op_id)
    expect(sent).toEqual(['R 10%', 'S 60%', 'S 80%'])
    expect(await db.outbox.count()).toBe(0)
  })

  it('envio independente (foto) recusado não segura o progresso do mesmo item', async () => {
    const sent: string[] = []
    registerHandler('t', async (p) => { sent.push((p as { label: string }).label) })
    registerHandler('foto', async () => { throw rejected }, { ordered: false })
    const t = Date.now()
    const photo = await enqueue({ ...op('foto S'), type: 'foto', target_id: 'S' }, 'u1', t)
    await enqueue({ ...op('S 80%'), target_id: 'S' }, 'u1', t + 1)
    await flush({ force: true })
    expect((await db.outbox.get(photo.op_id))?.status).toBe('error')
    expect(sent).toEqual(['S 80%'])
  })

  it('upgrade do banco do aparelho (v1 → v2) mantém a fila e o cache', async () => {
    const name = `upgrade-${Date.now()}`
    const { default: Dexie } = await import('dexie')
    // Banco como o 4a deixou no aparelho (só a versão 1).
    const legacy = new Dexie(name)
    legacy.version(1).stores({ outbox: 'op_id, user_id, [user_id+status], target_id', cache: 'key, user_id' })
    await legacy.table('outbox').put({ op_id: 'velho', user_id: 'u1', status: 'pending' })
    await legacy.table('cache').put({ key: 'k', user_id: 'u1', value: 1, saved_at: '' })
    legacy.close()
    const upgraded = new OfflineDb(name)
    expect(await upgraded.outbox.get('velho')).toBeTruthy()
    expect(await upgraded.cache.get('k')).toBeTruthy()
    expect(await upgraded.files.count()).toBe(0)
    upgraded.close()
  })

  it('descartar o envio recusado libera os seguintes do mesmo item', async () => {
    const sent: string[] = []
    registerHandler('t', async (p) => {
      const label = (p as { label: string }).label
      if (label === 'S 60%') throw rejected
      sent.push(label)
    })
    const t = Date.now()
    const first = await enqueue({ ...op('S 60%'), target_id: 'S' }, 'u1', t)
    await enqueue({ ...op('S 80%'), target_id: 'S' }, 'u1', t + 1)
    await flush({ force: true })
    expect(sent).toEqual([])
    await discard(first.op_id)
    expect(sent).toEqual(['S 80%'])
  })

  it('HTTP 503 sem código SQL fica na fila', async () => {
    registerHandler('t', async () => { throw { code: '', message: 'Service Unavailable', status: 503 } })
    expect(await submit(op('a'))).toBe('queued')
    expect((await db.outbox.toArray())[0]?.status).toBe('pending')
  })

  it('ao sair, o estado de envio da sessão anterior é zerado', async () => {
    registerHandler('t', async () => undefined)
    await submit(op('a'))
    syncState.sessionExpired = true
    resetSyncState()
    expect(syncState).toMatchObject({ sentCount: 0, lastSentAt: 0, sessionExpired: false })
  })

  it('não envia pendências de outro usuário do aparelho', async () => {
    const handler = vi.fn(async () => undefined)
    registerHandler('t', handler)
    await enqueue(op('de outro'), 'u2')
    await flush({ force: true })
    expect(handler).not.toHaveBeenCalled()
    expect(await db.outbox.count()).toBe(1)
  })

  it('sem sessão não aceita novo envio', async () => {
    user = null
    await expect(submit(op('a'))).rejects.toThrow('Entre novamente')
    expect(await db.outbox.count()).toBe(0)
  })

  it('token vencido e renovação sem rede: a foto fica guardada com o dono da aba e sai quando a sessão volta', async () => {
    const handler = vi.fn(async () => undefined)
    registerHandler('t', handler)
    setExpectedUser('u1')
    user = null
    expect(await submit(op('foto'))).toBe('queued')
    expect(handler).not.toHaveBeenCalled()
    expect(await db.outbox.toArray()).toMatchObject([{ user_id: 'u1', status: 'pending' }])
    expect(syncState.sessionExpired).toBe(true)
    user = 'u1'
    await flush({ force: true })
    expect(handler).toHaveBeenCalledTimes(1)
    expect(await db.outbox.count()).toBe(0)
  })

  it('depois de Sair (aba congelada) ou sem dono da aba, nada é guardado mesmo sem sessão', async () => {
    registerHandler('t', async () => undefined)
    user = null
    await expect(submit(op('sem dono'))).rejects.toThrow('Entre novamente')
    setExpectedUser('u1')
    freezeSubmissions()
    await expect(submit(op('depois de sair'))).rejects.toThrow()
    expect(await db.outbox.count()).toBe(0)
  })

  it('sessão de outra pessoa na aba não guarda em nome do dono antigo nem do novo', async () => {
    registerHandler('t', async () => undefined)
    setExpectedUser('u1')
    user = 'u2'
    await expect(submit(op('a'))).rejects.toThrow('Sua sessão mudou')
    expect(await db.outbox.count()).toBe(0)
  })

  it('sessão lenta mas válida: a foto é guardada na hora com o dono da aba e sai uma vez só quando a sessão responde', async () => {
    SESSION_WAIT.ms = 30
    const handler = vi.fn(async () => undefined)
    registerHandler('t', handler)
    setExpectedUser('u1')
    setUserProvider(() => new Promise((resolve) => setTimeout(() => resolve('u1'), 400)))
    const started = Date.now()
    expect(await submit(op('foto'))).toBe('queued')
    // Não esperou a sessão: a foto já está no aparelho, e a sessão lenta não é "expirada".
    expect(Date.now() - started).toBeLessThan(300)
    expect(await db.outbox.toArray()).toMatchObject([{ user_id: 'u1', status: 'pending' }])
    expect(syncState.sessionExpired).toBe(false)
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1), { timeout: 5000 })
    await vi.waitFor(async () => expect(await db.outbox.count()).toBe(0))
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('troca de conta durante a espera da sessão: guarda com o dono da aba e não envia pela conta nova', async () => {
    SESSION_WAIT.ms = 30
    const handler = vi.fn(async () => undefined)
    registerHandler('t', handler)
    setExpectedUser('u1')
    setUserProvider(() => new Promise((resolve) => setTimeout(() => resolve('u2'), 400)))
    expect(await submit(op('foto'))).toBe('queued')
    await new Promise((resolve) => setTimeout(resolve, 900))
    expect(handler).not.toHaveBeenCalled()
    expect(await db.outbox.toArray()).toMatchObject([{ user_id: 'u1', status: 'pending' }])
    // Resposta que chega a tempo e é de outra pessoa continua recusada, sem guardar nada.
    SESSION_WAIT.ms = 2000
    await db.outbox.clear()
    setUserProvider(async () => 'u2')
    await expect(submit(op('outra'))).rejects.toThrow('Sua sessão mudou')
    expect(await db.outbox.count()).toBe(0)
  })

  it('foto sem rede não segura o progresso nem o RDO que vêm depois', async () => {
    const sent: string[] = []
    registerHandler('t', async (p) => { sent.push((p as { label: string }).label) })
    registerHandler('foto', async () => { throw offline }, { ordered: false })
    const t = Date.now()
    const photo = await enqueue({ ...op('foto S'), type: 'foto', target_id: 'S' }, 'u1', t)
    await enqueue({ ...op('S 80%'), target_id: 'S' }, 'u1', t + 1)
    await enqueue({ ...op('R 10%'), target_id: 'R' }, 'u1', t + 2)
    await flush({ force: true })
    expect(sent).toEqual(['S 80%', 'R 10%'])
    const waiting = await db.outbox.get(photo.op_id)
    expect(waiting).toMatchObject({ status: 'pending', attempts: 1 })
    expect(waiting?.last_error).toBeTruthy()
  })

  it('a primeira foto que falha por rede faz a rodada pular as outras fotos, e o RDO sai', async () => {
    const sent: string[] = []
    const photoCalls: string[] = []
    registerHandler('t', async (p) => { sent.push((p as { label: string }).label) })
    registerHandler('foto', async (p) => { photoCalls.push((p as { label: string }).label); throw offline }, { ordered: false })
    const t = Date.now()
    const first = await enqueue({ ...op('foto 1'), type: 'foto', target_id: 'S' }, 'u1', t)
    const second = await enqueue({ ...op('foto 2'), type: 'foto', target_id: 'S' }, 'u1', t + 1)
    await enqueue({ ...op('RDO'), target_id: 'R' }, 'u1', t + 2)
    await flush({ force: true })
    expect(photoCalls).toEqual(['foto 1'])
    expect(sent).toEqual(['RDO'])
    expect(await db.outbox.get(first.op_id)).toMatchObject({ status: 'pending', attempts: 1 })
    // A segunda nem foi tentada: continua como estava e volta na próxima rodada.
    expect(await db.outbox.get(second.op_id)).toMatchObject({ status: 'pending', attempts: 0 })
  })

  it('sem force, a foto esperando nova tentativa não segura o resto e sai quando a hora chega', async () => {
    const sent: string[] = []
    let photoCalls = 0
    registerHandler('t', async (p) => { sent.push((p as { label: string }).label) })
    registerHandler('foto', async () => { photoCalls++ }, { ordered: false })
    const photo = await enqueueAs({ ...op('foto S'), type: 'foto', target_id: 'S' }, 'u1', Date.now())
    await enqueueAs({ ...op('S 80%'), target_id: 'S' }, 'u1', Date.now() + 1)
    await db.outbox.update(photo.op_id, { attempts: 1, next_attempt_at: Date.now() + 60_000 })
    await flush()
    expect(sent).toEqual(['S 80%'])
    expect(photoCalls).toBe(0)
    await db.outbox.update(photo.op_id, { next_attempt_at: Date.now() - 1 })
    await flush()
    expect(photoCalls).toBe(1)
    expect(await db.outbox.count()).toBe(0)
  })

  it('20 itens salvos sobrevivem ao fechar o app (nova conexão com o banco local)', async () => {
    for (let i = 0; i < 20; i++) await enqueue(op(`item ${i}`), 'u1', Date.now() + i)
    db.close()
    const reopened = new OfflineDb()
    const list = await reopened.outbox.where('user_id').equals('u1').sortBy('op_id')
    expect(list.map((o) => o.label)).toEqual(Array.from({ length: 20 }, (_, i) => `item ${i}`))
    reopened.close()
    await db.open()
  })
})

describe('cache de leitura', () => {
  it('sem rede devolve a última versão salva', async () => {
    await cachedRead('k', 'u1', async () => ({ v: 1 }))
    const r = await cachedRead('k', 'u1', async () => { throw offline })
    expect(r).toMatchObject({ value: { v: 1 }, fromCache: true })
  })
  it('aparelho sem rede (navigator.onLine falso) vai direto à cópia local, sem chamar o servidor', async () => {
    await cachedRead('k', 'u1', async () => ({ v: 1 }))
    const fetcher = vi.fn(async () => ({ v: 2 }))
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      const r = await cachedRead('k', 'u1', fetcher)
      expect(r).toMatchObject({ value: { v: 1 }, fromCache: true })
      expect(fetcher).not.toHaveBeenCalled()
      // Sem cópia local: o erro de rede chega à tela.
      await expect(cachedRead('nada', 'u1', fetcher)).rejects.toMatchObject({ status: 0 })
    } finally {
      onLine.mockRestore()
    }
  })
  it('erro de regra não usa cache', async () => {
    await cachedRead('k', 'u1', async () => 1)
    await expect(cachedRead('k', 'u1', async () => { throw rejected })).rejects.toEqual(rejected)
  })
  it('cache é por usuário', async () => {
    await cachedRead('k', 'u1', async () => 1)
    await expect(cachedRead('k', 'u2', async () => { throw offline })).rejects.toEqual(offline)
  })
  it('cada usuário vê só a própria cópia (u1 e u2 com a mesma tela)', async () => {
    await cachedRead('rdo:org1:p1', 'u1', async () => 'de u1')
    await cachedRead('rdo:org1:p1', 'u2', async () => 'de u2')
    await expect(cachedRead('rdo:org1:p1', 'u1', async () => { throw offline })).resolves.toMatchObject({ value: 'de u1' })
    await expect(cachedRead('rdo:org1:p1', 'u2', async () => { throw offline })).resolves.toMatchObject({ value: 'de u2' })
    // A empresa faz parte da chave da tela: org2 não enxerga a cópia de org1.
    await expect(cachedRead('rdo:org2:p1', 'u1', async () => { throw offline })).rejects.toEqual(offline)
  })
  it('sem usuário (sessão ausente) e sem rede: erro, nunca cópia', async () => {
    await cachedRead('k', 'u1', async () => 1)
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      await expect(cachedRead('k', null, async () => 2)).rejects.toMatchObject({ status: 0 })
    } finally {
      onLine.mockRestore()
    }
  })
  it('"Tentar de novo" (force) vai ao servidor mesmo com navigator.onLine falso', async () => {
    await cachedRead('k', 'u1', async () => 1)
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      await expect(cachedRead('k', 'u1', async () => 2, undefined, undefined, { force: true }))
        .resolves.toMatchObject({ value: 2, fromCache: false })
    } finally {
      onLine.mockRestore()
    }
  })
  it('conexão pendurada com cópia: devolve a cópia no tempo-limite e a resposta tardia atualiza a cópia', async () => {
    await cachedRead('k', 'u1', async () => 1)
    let answer: (v: number) => void = () => undefined
    const late = new Promise<number>((resolve) => { answer = resolve })
    const r = await cachedRead('k', 'u1', () => late, undefined, undefined, { timeoutMs: 20 })
    expect(r).toMatchObject({ value: 1, fromCache: true })
    answer(3)
    await vi.waitFor(async () => expect((await db.cache.get('u1:k'))?.value).toBe(3))
  })
  it('leitura lenta sem cópia: espera a rede (4G lento ainda responde)', async () => {
    const slow = new Promise<number>((resolve) => setTimeout(() => resolve(7), 60))
    await expect(cachedRead('novo', 'u1', () => slow, undefined, undefined, { timeoutMs: 10 }))
      .resolves.toMatchObject({ value: 7, fromCache: false })
  })
  it('gateway de rede (portal cativo 511, 503) cai na cópia', async () => {
    await cachedRead('k', 'u1', async () => 1)
    for (const status of [511, 503]) {
      await expect(cachedRead('k', 'u1', async () => { throw { status, message: 'Network Authentication Required' } }))
        .resolves.toMatchObject({ value: 1, fromCache: true })
    }
  })
  it('401/403 do servidor não caem na cópia e a apagam (permissão revogada não vale offline)', async () => {
    for (const err of [{ status: 403, code: '42501', message: 'permission denied' }, { status: 401, message: 'JWT expired' }]) {
      await cachedRead('k', 'u1', async () => 1)
      await expect(cachedRead('k', 'u1', async () => { throw err })).rejects.toEqual(err)
      expect(await db.cache.get('u1:k')).toBeUndefined()
      await expect(cachedRead('k', 'u1', async () => { throw offline })).rejects.toEqual(offline)
    }
  })
  it('recusa (403) que chega depois do tempo-limite vence: apaga a cópia e avisa a tela', async () => {
    await cachedRead('k', 'u1', async () => 1)
    const refused = { status: 403, code: '42501', message: 'permission denied' }
    let fail: (e: unknown) => void = () => undefined
    const late = new Promise<number>((_, reject) => { fail = reject })
    const onLateRefusal = vi.fn()
    const r = await cachedRead('k', 'u1', () => late, undefined, undefined, { timeoutMs: 20, onLateRefusal })
    expect(r).toMatchObject({ value: 1, fromCache: true })
    fail(refused)
    await vi.waitFor(() => expect(onLateRefusal).toHaveBeenCalledWith(refused))
    expect(await db.cache.get('u1:k')).toBeUndefined()
  })
  it('falha de rede tardia não avisa nem apaga a cópia', async () => {
    await cachedRead('k', 'u1', async () => 1)
    let fail: (e: unknown) => void = () => undefined
    const late = new Promise<number>((_, reject) => { fail = reject })
    const onLateRefusal = vi.fn()
    await cachedRead('k', 'u1', () => late, undefined, undefined, { timeoutMs: 20, onLateRefusal })
    fail(offline)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(onLateRefusal).not.toHaveBeenCalled()
    expect((await db.cache.get('u1:k'))?.value).toBe(1)
  })
  it('"Tentar de novo" com navigator.onLine falso e 401 real: recusa, nunca a cópia', async () => {
    await cachedRead('k', 'u1', async () => 1)
    const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      const err = { status: 401, code: 'PGRST301', message: 'JWT inválido' }
      await expect(cachedRead('k', 'u1', async () => { throw err }, undefined, undefined, { force: true })).rejects.toEqual(err)
      expect(await db.cache.get('u1:k')).toBeUndefined()
    } finally { spy.mockRestore() }
  })
  it('resposta que chega depois do logout não grava cópia e a leitura é cancelada', async () => {
    const { clearUserCache } = await import('./cache')
    let answer: (v: number) => void = () => undefined
    let signal: AbortSignal | undefined
    const read = cachedRead('k', 'u1', (s) => { signal = s; return new Promise<number>((resolve) => { answer = resolve }) })
    await vi.waitFor(() => expect(signal).toBeDefined())
    await clearUserCache('u1')
    expect(signal?.aborted).toBe(true)
    answer(9)
    await read
    expect(await db.cache.get('u1:k')).toBeUndefined()
  })
  it('limpeza do login (prune) não cancela a leitura da 1ª tela do usuário atual, só a de outra pessoa', async () => {
    const { pruneCache } = await import('./cache')
    const answers: Record<string, (v: number) => void> = {}
    const signals: Record<string, AbortSignal> = {}
    const mine = cachedRead('k', 'u1', (s) => { signals.u1 = s; return new Promise<number>((resolve) => { answers.u1 = resolve }) })
    const other = cachedRead('k', 'u2', (s) => { signals.u2 = s; return new Promise<number>((resolve) => { answers.u2 = resolve }) })
    await vi.waitFor(() => expect(signals.u1 && signals.u2).toBeTruthy())
    await pruneCache('u1')
    expect(signals.u1?.aborted).toBe(false)
    expect(signals.u2?.aborted).toBe(true)
    answers.u1?.(1)
    answers.u2?.(2)
    await expect(mine).resolves.toMatchObject({ value: 1, fromCache: false })
    await other.catch(() => undefined)
    expect((await db.cache.get('u1:k'))?.value).toBe(1)
    expect(await db.cache.get('u2:k')).toBeUndefined()
  })
  it('respostas fora de ordem: a leitura mais antiga não sobrescreve a cópia da mais nova', async () => {
    let oldAnswer: (v: string) => void = () => undefined
    const older = cachedRead('k', 'u1', () => new Promise<string>((resolve) => { oldAnswer = resolve }))
    await cachedRead('k', 'u1', async () => 'novo')
    oldAnswer('velho')
    await expect(older).resolves.toMatchObject({ value: 'velho', fromCache: false })
    expect((await db.cache.get('u1:k'))?.value).toBe('novo')
  })
  it('cancelamento por quem chama (tela fechada) aborta a leitura', async () => {
    const controller = new AbortController()
    let signal: AbortSignal | undefined
    const read = cachedRead('k', 'u1', (s) => { signal = s; return new Promise<number>(() => undefined) }, undefined, undefined,
      { signal: controller.signal, timeoutMs: 10 })
    await vi.waitFor(() => expect(signal).toBeDefined())
    controller.abort()
    expect(signal?.aborted).toBe(true)
    void read.catch(() => undefined)
  })
})

describe('pendência antiga', () => {
  it('alerta quando há item esperando envio há mais de 24 h', async () => {
    const { useOutbox } = await import('./useOutbox')
    const { effectScope, ref, nextTick } = await import('vue')
    await enqueue(op('velho'), 'u1', Date.now() - 25 * 60 * 60_000)
    const scope = effectScope()
    const state = scope.run(() => useOutbox(ref('u1')))
    await vi.waitFor(() => expect(state?.pending.value).toHaveLength(1))
    await nextTick()
    expect(state?.stale.value).toBe(true)
    scope.stop()
  })
})

describe('troca de usuário e retenção', () => {
  it('não envia pendência se a sessão mudou para outra pessoa no meio do envio', async () => {
    const handler = vi.fn(async () => undefined)
    registerHandler('t', handler)
    await enqueue(op('de u1'), 'u1')
    let calls = 0
    setUserProvider(async () => (++calls === 1 ? 'u1' : 'u2'))
    await flush({ force: true })
    expect(handler).not.toHaveBeenCalled()
    expect(await db.outbox.count()).toBe(1)
  })

  it('no login, cache de outra pessoa e cache vencido saem do aparelho', async () => {
    const { pruneCache, CACHE_TTL_MS } = await import('./cache')
    const old = new Date(Date.now() - CACHE_TTL_MS - 1000).toISOString()
    await db.cache.bulkPut([
      { key: 'u1:a', user_id: 'u1', value: 1, saved_at: new Date().toISOString() },
      { key: 'u1:b', user_id: 'u1', value: 1, saved_at: old },
      { key: 'u2:a', user_id: 'u2', value: 1, saved_at: new Date().toISOString() },
    ])
    await pruneCache('u1')
    expect((await db.cache.toArray()).map((c) => c.key)).toEqual(['u1:a'])
  })

  it('cache vencido não é usado sem rede', async () => {
    const { CACHE_TTL_MS } = await import('./cache')
    await db.cache.put({ key: 'u1:k', user_id: 'u1', value: 1, saved_at: new Date(Date.now() - CACHE_TTL_MS - 1000).toISOString() })
    await expect(cachedRead('k', 'u1', async () => { throw offline })).rejects.toEqual(offline)
  })

  it('erro guardado no aparelho é a mensagem tratada, sem detalhe cru', async () => {
    registerHandler('t', async () => { throw { code: '42501', message: 'permission denied for table x' } })
    const queued = await enqueue(op('a'), 'u1')
    await flush()
    expect((await db.outbox.get(queued.op_id))?.last_error).toBe('Você não tem permissão para esta ação.')
  })

  describe('aparelho compartilhado (troca de usuário e duas abas)', () => {
    const photo = { display: { bytes: new ArrayBuffer(4), type: 'image/jpeg' }, thumb: { bytes: new ArrayBuffer(2), type: 'image/jpeg' } }

    it('o envio fica preso ao dono da operação enquanto o handler roda', async () => {
      let during: string | null = null
      registerHandler('t', async () => { during = pinnedUser() })
      await submit(op('a'))
      expect(during).toBe('u1')
      expect(pinnedUser()).toBeNull()
    })

    it('B entra em outra aba: a aba de A não fixa B nem envia a fila dele', async () => {
      const seen = vi.fn()
      registerHandler('t', async () => seen())
      await enqueueAs(op('b'), 'u2')
      setExpectedUser('u1')
      user = 'u2'
      await flush({ force: true })
      expect(seen).not.toHaveBeenCalled()
      expect(pinnedUser()).toBeNull()
      expect(await db.outbox.count()).toBe(1)
    })

    it('B assume no meio do envio e o servidor recusa (403): a operação e as fotos de A ficam, sem marcar erro', async () => {
      registerHandler('t', async () => { user = 'u2'; throw { status: 403, code: '42501', message: 'permission denied' } })
      expect(await submit(op('a'), photo)).toBe('queued')
      const [saved] = await db.outbox.toArray()
      expect(saved).toMatchObject({ user_id: 'u1', status: 'pending', attempts: 0 })
      expect(await db.files.get(saved!.op_id)).toBeTruthy()
      expect(syncState.sentCount).toBe(0)
      expect(pinnedUser()).toBeNull()
    })

    it('recusa com o mesmo usuário continua descartando só depois de subir o erro (comportamento anterior)', async () => {
      registerHandler('t', async () => { throw rejected })
      await expect(submit(op('a'), photo)).rejects.toEqual(rejected)
      expect(await db.outbox.count()).toBe(0)
      expect(await db.files.count()).toBe(0)
    })

    it('outra aba marcou erro enquanto este envio rodava: o item não é apagado como "enviado"', async () => {
      registerHandler('t', async (_p, o) => { await db.outbox.update(o.op_id, { status: 'error', last_error: 'recusado na outra aba' }) })
      const queued = await enqueue(op('a'), 'u1', Date.now(), photo)
      await flush({ force: true })
      expect(await db.outbox.get(queued.op_id)).toMatchObject({ status: 'error', last_error: 'recusado na outra aba' })
      expect(await db.files.get(queued.op_id)).toBeTruthy()
      expect(syncState.sentCount).toBe(0)
    })

    it('outra aba já enviou e removeu: este envio não conta como enviado nem falha', async () => {
      registerHandler('t', async (_p, o) => { await db.outbox.delete(o.op_id) })
      await enqueue(op('a'), 'u1')
      await flush({ force: true })
      expect(syncState.sentCount).toBe(0)
      expect(await db.outbox.count()).toBe(0)
    })

    it('recusa marcada depois que a outra aba removeu o item não ressuscita erro', async () => {
      registerHandler('t', async (_p, o) => { await db.outbox.delete(o.op_id); throw rejected })
      await enqueue(op('a'), 'u1')
      await flush({ force: true })
      expect(await db.outbox.count()).toBe(0)
    })

    it('o ciclo de envio roda dentro da trava entre abas (Web Locks, ifAvailable)', async () => {
      const events: string[] = []
      const request = vi.fn(async (_n: string, _o: unknown, fn: (l: unknown) => Promise<unknown>) => { events.push('trava'); const r = await fn({}); events.push('solta'); return r })
      Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true })
      try {
        registerHandler('t', async () => { events.push('envia') })
        await submit(op('a'))
        expect(request).toHaveBeenCalledWith(FLUSH_LOCK, { ifAvailable: true }, expect.any(Function))
        expect(events).toEqual(['trava', 'envia', 'solta'])
      } finally {
        Reflect.deleteProperty(navigator, 'locks')
      }
    })

    it('outra aba já está enviando: esta sai sem esperar, e confere de novo depois', async () => {
      const timers = vi.spyOn(globalThis, 'setTimeout')
      const request = vi.fn(async (_n: string, _o: unknown, fn: (l: unknown) => Promise<unknown>) => fn(null))
      Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true })
      try {
        const handler = vi.fn(async () => undefined)
        registerHandler('t', handler)
        await enqueue(op('a'), 'u1')
        await flush({ force: true })
        expect(handler).not.toHaveBeenCalled()
        expect(timers.mock.calls.some(([, ms]) => ms === 3000)).toBe(true)
        Reflect.deleteProperty(navigator, 'locks')
        await flush({ force: true })
        expect(handler).toHaveBeenCalledOnce()
      } finally {
        timers.mockRestore()
        Reflect.deleteProperty(navigator, 'locks')
      }
    })

    it('handler que retorna sem lançar depois de a sessão mudar não tira a operação da fila', async () => {
      registerHandler('t', async () => { user = 'u2' })
      await enqueue(op('a'), 'u1', Date.now(), photo)
      await flush({ force: true })
      const [saved] = await db.outbox.toArray()
      expect(saved).toMatchObject({ user_id: 'u1', status: 'pending' })
      expect(await db.files.get(saved!.op_id)).toBeTruthy()
      expect(syncState.sentCount).toBe(0)
    })

    it('tela de A (dono da aba) não grava item de B, mesmo antes do evento de troca', async () => {
      setExpectedUser('u1')
      user = 'u2' // outra aba já trocou a sessão guardada
      const handler = vi.fn(async () => undefined)
      registerHandler('t', handler)
      await expect(submit(op('a'))).rejects.toThrow(/sessão mudou/i)
      await expect(enqueue(op('a'), 'u2')).rejects.toThrow(/sessão mudou/i)
      expect(await db.outbox.count()).toBe(0)
      expect(handler).not.toHaveBeenCalled()
    })

    it('enqueueAs guarda sob o dono original mesmo congelado (rascunho da troca obrigatória)', async () => {
      setExpectedUser('u1')
      freezeSubmissions()
      const saved = await enqueueAs(op('rascunho'), 'u1')
      expect(saved.user_id).toBe('u1')
    })

    it('retry e discard conferem dono e status: item de outra pessoa não é alterado', async () => {
      const mine = await enqueue(op('a'), 'u1')
      const theirs = await enqueueAs(op('b'), 'u2')
      await db.outbox.bulkUpdate([{ key: mine.op_id, changes: { status: 'error' } }, { key: theirs.op_id, changes: { status: 'error' } }])
      registerHandler('t', async () => undefined)
      setExpectedUser('u1')
      await retry(theirs.op_id)
      await discard(theirs.op_id)
      expect((await db.outbox.get(theirs.op_id))?.status).toBe('error')
      await discard(mine.op_id)
      expect(await db.outbox.get(mine.op_id)).toBeUndefined()
    })

    it('retry de item pendente (não erro) não faz nada', async () => {
      const pending = await enqueue(op('a'), 'u1')
      await db.outbox.update(pending.op_id, { attempts: 3 })
      await retry(pending.op_id)
      expect((await db.outbox.get(pending.op_id))?.attempts).toBe(3)
    })

    it('durante a troca de identidade retry e discard ficam bloqueados', async () => {
      const failed = await enqueue(op('a'), 'u1')
      await db.outbox.update(failed.op_id, { status: 'error' })
      freezeSubmissions()
      await retry(failed.op_id)
      await discard(failed.op_id)
      expect((await db.outbox.get(failed.op_id))?.status).toBe('error')
    })

    it('identidade da aba mudou: nada novo entra na fila até recarregar', async () => {
      freezeSubmissions()
      await expect(submit(op('a'))).rejects.toThrow(/sessão mudou/i)
      expect(await db.outbox.count()).toBe(0)
    })
  })
})
