import 'fake-indexeddb/auto'
import { beforeEach, expect, it, vi } from 'vitest'
import { OFFLINE_DB_NAME } from './names'

const saved_at = new Date().toISOString()
const exists = async () => (await indexedDB.databases()).some((d) => d.name === OFFLINE_DB_NAME)

beforeEach(async () => {
  const { db } = await import('./db')
  db.close()
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(OFFLINE_DB_NAME)
    req.onsuccess = resolve
    req.onerror = reject
  })
  vi.resetModules()
})

it('sem banco offline no aparelho (portal do cliente), limpar não cria o banco', async () => {
  const lazy = await import('./lazy')
  expect(await lazy.hasOfflineDb()).toBe(false)
  await lazy.clearUserCacheLazy('cliente')
  await lazy.clearAllCacheLazy()
  await lazy.pruneCacheLazy('cliente')
  expect(await lazy.pendingOpsCount('cliente')).toBe(0)
  expect(await exists()).toBe(false)
})

it('com banco de outro usuário no aparelho, logout e troca de usuário limpam mesmo sem a fila ligada', async () => {
  const { db } = await import('./db')
  await db.cache.bulkPut([
    { key: 'equipe:rdo', user_id: 'equipe', value: 1, saved_at },
    { key: 'outra:rdo', user_id: 'outra', value: 2, saved_at },
    { key: 'cliente:x', user_id: 'cliente', value: 3, saved_at },
  ])
  const lazy = await import('./lazy')
  expect(await lazy.hasOfflineDb()).toBe(true)

  await lazy.clearUserCacheLazy('equipe')
  expect((await db.cache.toArray()).map((c) => c.user_id).sort()).toEqual(['cliente', 'outra'])
  await lazy.pruneCacheLazy('cliente')
  expect((await db.cache.toArray()).map((c) => c.user_id)).toEqual(['cliente'])
  await lazy.clearAllCacheLazy()
  expect(await db.cache.count()).toBe(0)
})

it('conta os envios guardados do usuário para o aviso antes de sair', async () => {
  const { db } = await import('./db')
  const op = { kind: 'demo', payload: {}, status: 'pending', attempts: 0, created_at_device: saved_at }
  await db.outbox.bulkPut([
    { ...op, op_id: '1', user_id: 'equipe' },
    { ...op, op_id: '2', user_id: 'equipe', status: 'error' },
    { ...op, op_id: '3', user_id: 'outra' },
  ] as never)
  const lazy = await import('./lazy')
  expect(await lazy.pendingOpsCount('equipe')).toBe(2)
})
