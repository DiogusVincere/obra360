import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

describe('limpeza do cache quando o chunk do Dexie não carrega (deploy novo, sem rede)', () => {
  afterEach(() => {
    vi.doUnmock('./cache')
    vi.doUnmock('./boot')
    vi.restoreAllMocks()
    localStorage.clear()
  })

  async function seed() {
    const { db } = await import('./db')
    await db.cache.bulkPut([
      { key: 'equipe:rdo', user_id: 'equipe', value: 1, saved_at },
      { key: 'outra:rdo', user_id: 'outra', value: 2, saved_at },
    ])
    await db.outbox.put({ op_id: 'fila', user_id: 'equipe', kind: 'demo', payload: {}, status: 'pending', attempts: 0,
      created_at_device: saved_at } as never)
    db.close()
    vi.resetModules()
  }
  const read = async () => {
    vi.doUnmock('./cache')
    vi.resetModules()
    const { db } = await import('./db')
    return { cache: (await db.cache.toArray()).map((c) => c.user_id).sort(), outbox: await db.outbox.count() }
  }

  it('cai no IndexedDB direto: o cache do usuário sai e a fila fica', async () => {
    await seed()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.doMock('./cache', () => { throw new Error('Failed to fetch dynamically imported module') })
    const lazy = await import('./lazy')
    await lazy.clearUserCacheLazy('equipe')
    expect(localStorage.getItem('obra360:limpeza-cache-pendente')).toBeNull()
    expect(await read()).toEqual({ cache: ['outra'], outbox: 1 })
  })

  it('se nem o IndexedDB direto der certo, marca a limpeza pendente e o próximo boot limpa antes de ler', async () => {
    await seed()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.doMock('./cache', () => { throw new Error('Failed to fetch dynamically imported module') })
    const lazy = await import('./lazy')
    const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new DOMException('indisponível', 'UnknownError') })
    await expect(lazy.clearAllCacheLazy()).rejects.toThrow('indisponível')
    expect(localStorage.getItem('obra360:limpeza-cache-pendente')).toBe('1')

    open.mockRestore()
    await lazy.runPendingCacheCleanup()
    expect(localStorage.getItem('obra360:limpeza-cache-pendente')).toBeNull()
    expect(await read()).toEqual({ cache: [], outbox: 1 })
  })

  it('limpeza pelo IndexedDB direto num aparelho sem banco não cria o banco', async () => {
    const { clearCacheRaw } = await import('./rawDb')
    await clearCacheRaw()
    expect(await exists()).toBe(false)
  })

  it('boot da fila que falha não gera rejeição não tratada em whenOfflineStarted', async () => {
    vi.doMock('./boot', () => { throw new Error('chunk') })
    const lazy = await import('./lazy')
    await expect(lazy.startOfflineQueue()).rejects.toThrow()
    const action = vi.fn()
    lazy.whenOfflineStarted(action)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(action).not.toHaveBeenCalled()
  })

  it('navegador sem indexedDB.databases(): presume que há banco (a limpeza nunca é pulada)', async () => {
    const original = indexedDB.databases
    Object.defineProperty(indexedDB, 'databases', { value: undefined, configurable: true })
    try {
      const lazy = await import('./lazy')
      expect(await lazy.hasOfflineDb()).toBe(true)
    } finally {
      Object.defineProperty(indexedDB, 'databases', { value: original, configurable: true })
    }
  })
})
