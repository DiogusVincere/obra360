// OFFLINE-03: obras que abrem sem rede, montadas a partir das cópias que já existem no aparelho.
import 'fake-indexeddb/auto'
import { beforeEach, expect, it } from 'vitest'
import { listSavedProjects } from './cache'
import { db } from './db'
import { CACHE_TTL_MS, markCacheUntrusted, unmarkCacheCleanupPending } from './rawDb'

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
