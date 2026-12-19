// OFFLINE-03: obras que abrem sem rede, montadas a partir das cópias que já existem no aparelho.
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cachedRead, clearAllCache, dropLostProjects, droppedSince, listSavedProjects, nextSequence } from './cache'
import { db } from './db'
import { CACHE_TTL_MS, markCacheUntrusted, unmarkCacheCleanupPending } from './rawDb'
import { enterReadOnly, leaveReadOnly } from './readOnlyMode'

const now = new Date().toISOString()
const put = (key: string, value: unknown, saved_at = now) =>
  db.cache.put({ key, user_id: key.split(':')[0] as string, value, saved_at })
const rdo = (name: string, staff = true) => [{ name }, { staff }, [], null]
const access = (name: string, found = true) => ({ found, name })
const listed = async (user = 'ana') => (await listSavedProjects(user)).map((p) => [p.name, !!p.rdoSavedAt, !!p.wbsSavedAt])

beforeEach(async () => { unmarkCacheCleanupPending(); await db.cache.clear() })

it('mostra de cada obra só o que abre, com a data de cada cópia (B1, B2)', async () => {
  const earlier = new Date(Date.now() - 60_000).toISOString()
  await put('ana:rdo:org:p1', rdo('Só RDO'))
  await put('ana:wbs-access:org:p2', access('Só EAP'))
  await put('ana:wbs-tree:org:p2', {}, earlier)
  await put('ana:wbs-access:org:p3', access('EAP sem árvore'))
  await put('ana:rdo:org2:p4', rdo('As duas'))
  await put('ana:wbs-access:org2:p4', access('As duas'))
  await put('ana:wbs-tree:org2:p4', {})
  expect(await listed()).toEqual([['As duas', true, true], ['Só EAP', false, true], ['Só RDO', true, false]])
  expect((await listSavedProjects('ana'))[1]).toEqual({ orgId: 'org', projectId: 'p2', name: 'Só EAP', rdoSavedAt: null, wbsSavedAt: earlier })
})

it('cópias do dia, do RDO enviado e dos serviços não viram obra', async () => {
  await put('ana:rdo:org:p1:2026-12-18', { report: null })
  await put('ana:rdo-confirmed:org:p1:2026-12-18', {})
  await put('ana:rdo:services:org:p1', [])
  expect(await listed()).toEqual([])
})

it('obra não encontrada em uma das cópias, ou RDO de quem não é da equipe, não aparece', async () => {
  await put('ana:rdo:org:p1', rdo('Saiu da obra'))
  await put('ana:wbs-access:org:p1', access('', false))
  await put('ana:rdo:org:p2', [null, { staff: true }, [], null])
  await put('ana:wbs-access:org:p2', access('Outra'))
  await put('ana:wbs-tree:org:p2', {})
  await put('ana:rdo:org:p3', rdo('Cliente', false))
  await put('ana:rdo:org:p4', null)
  expect(await listed()).toEqual([])
})

it('cópia vencida, de outra pessoa ou com limpeza que falhou não aparece (B6)', async () => {
  const expired = new Date(Date.now() - CACHE_TTL_MS - 1000).toISOString()
  await put('ana:rdo:org:p1', rdo('Vencida'), expired)
  await put('ana:wbs-access:org:p2', access('Árvore vencida'))
  await put('ana:wbs-tree:org:p2', {}, expired)
  await put('bia:rdo:org:p3', rdo('Da Bia'))
  expect(await listed()).toEqual([])
  expect(await listed('bia')).toEqual([['Da Bia', true, false]])
  markCacheUntrusted()
  expect(await listed('bia')).toEqual([])
})

describe('limpeza por perda de acesso', () => {
  const keys = async () => (await db.cache.toCollection().primaryKeys()).sort()
  const lose = (...lost: string[]) => async (ids: string[]) => ids.filter((id) => !lost.includes(id))
  const same = () => true
  async function copies() {
    for (const p of ['p1', 'p2']) {
      for (const key of [`rdo:org:${p}`, `rdo:org:${p}:2026-12-18`, `rdo-confirmed:org:${p}:2026-12-18`, `rdo:services:org:${p}`,
        `wbs-access:org:${p}`, `wbs-tree:org:${p}`]) await put(`ana:${key}`, {}, new Date(Date.now() - 1000).toISOString())
    }
    return (await keys()).filter((k) => k.includes('p1'))
  }

  it('apaga todas as cópias da obra perdida e só elas; a fila e as cópias de outra pessoa ficam (B4)', async () => {
    const kept = await copies()
    await put('bia:rdo:org:p2', {}, new Date(0).toISOString())
    await db.outbox.put({ op_id: 'op', user_id: 'ana', project_id: 'p2', status: 'pending' } as never)
    const asked = vi.fn(lose('p2'))
    await dropLostProjects('ana', asked, same)
    expect(asked.mock.calls).toEqual([[['p1', 'p2']]])
    expect(await keys()).toEqual([...kept, 'bia:rdo:org:p2'].sort())
    expect(await db.outbox.count()).toBe(1)
    await db.outbox.clear()
  })

  it('erro, outra conta ou limpeza no meio não apaga; sem cópias, nem pergunta (B4a)', async () => {
    const asked = vi.fn(lose('p1', 'p2'))
    await dropLostProjects('ana', asked, same)
    expect(asked).not.toHaveBeenCalled()
    await copies()
    await dropLostProjects('ana', async () => { throw new TypeError('Failed to fetch') }, same)
    await dropLostProjects('ana', lose('p1', 'p2'), () => false)
    // O login venceu sem rede enquanto a pergunta estava no ar: no modo só leitura nada é apagado (#52).
    await dropLostProjects('ana', async () => { enterReadOnly({ uid: 'ana', email: null, expiresAtMs: Date.now(), iatMs: null }); return [] }, same)
    leaveReadOnly()
    expect(await db.cache.count()).toBe(12)
    await dropLostProjects('ana', async () => { await clearAllCache(); await put('ana:rdo:org:p1', {}, new Date(0).toISOString()); return [] }, same)
    expect(await keys()).toEqual(['ana:rdo:org:p1'])
  })

  it('lote com erro não apaga nada dele; os outros lotes seguem', async () => {
    for (let i = 0; i < 150; i++) await put(`ana:rdo:org:p${String(i).padStart(3, '0')}`, {}, new Date(0).toISOString())
    let batch = 0
    await dropLostProjects('ana', async (ids) => { expect(ids.length).toBeLessThanOrEqual(100); if (batch++ === 0) throw new Error('x'); return [] }, same)
    expect(await db.cache.count()).toBe(100)
  })

  it('leitura em curso: a da obra 1 grava, a da obra 2 não traz a cópia de volta; leitura nova volta a gravar (B4b)', async () => {
    const done: Array<() => void> = []
    const reading = ['p1', 'p2'].map((p) => cachedRead(`wbs-tree:org:${p}`, 'ana', () => new Promise<string>((resolve) => { done.push(() => resolve(p)) })))
    const sending = nextSequence()
    await copies()
    await dropLostProjects('ana', lose('p2'), same)
    for (const finish of done) finish()
    expect((await Promise.all(reading)).map((r) => r.value)).toEqual(['p1', 'p2'])
    expect((await db.cache.get('ana:wbs-tree:org:p1'))?.value).toBe('p1')
    expect(await db.cache.get('ana:wbs-tree:org:p2')).toBeUndefined()
    // O envio do RDO iniciado antes segue a mesma regra.
    expect(droppedSince('ana:rdo-confirmed:org:p2:2026-12-18', sending)).toBe(true)
    expect(droppedSince('ana:rdo-confirmed:org:p1:2026-12-18', sending)).toBe(false)
    await cachedRead('wbs-tree:org:p2', 'ana', async () => 'nova')
    expect((await db.cache.get('ana:wbs-tree:org:p2'))?.value).toBe('nova')
  })

  it('árvore de obra perdida regravada por outra aba: não aparece na lista e sai na limpeza seguinte', async () => {
    await put('ana:wbs-tree:org:p2', [], new Date(Date.now() - 1000).toISOString())
    expect(await listed()).toEqual([])
    await dropLostProjects('ana', lose('p2'), same)
    expect(await db.cache.count()).toBe(0)
  })

  it('cópia gravada por leitura iniciada depois da pergunta fica', async () => {
    await put('ana:rdo:org:p2', {}, new Date(0).toISOString())
    await dropLostProjects('ana', async () => { await cachedRead('rdo:org:p2', 'ana', async () => 'nova'); return [] }, same)
    expect((await db.cache.get('ana:rdo:org:p2'))?.value).toBe('nova')
  })
})
