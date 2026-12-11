import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CACHE_TTL_MS, OFFLINE_DB_NAME } from './names'
import { clearCacheRaw, freshEntry, offlineDbState, RAW_CLEAR_TIMEOUT_MS } from './rawDb'

const exists = async () => (await indexedDB.databases()).some((d) => d.name === OFFLINE_DB_NAME)

async function seed(rows: object[]) {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.open(OFFLINE_DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('cache', { keyPath: 'key' })
    req.onsuccess = () => {
      const tx = req.result.transaction('cache', 'readwrite')
      for (const r of rows) tx.objectStore('cache').put(r)
      tx.oncomplete = () => { req.result.close(); resolve() }
      tx.onerror = () => reject(tx.error)
    }
    req.onerror = () => reject(req.error)
  })
}
async function keys() {
  return new Promise<string[]>((resolve, reject) => {
    const req = indexedDB.open(OFFLINE_DB_NAME)
    req.onsuccess = () => {
      const all = req.result.transaction('cache').objectStore('cache').getAllKeys()
      all.onsuccess = () => { req.result.close(); resolve((all.result as string[]).sort()) }
    }
    req.onerror = () => reject(req.error)
  })
}

beforeEach(async () => {
  await new Promise((resolve) => { const r = indexedDB.deleteDatabase(OFFLINE_DB_NAME); r.onsuccess = r.onerror = resolve })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('offlineDbState', () => {
  it('diz se o banco existe, sem criá-lo', async () => {
    expect(await offlineDbState()).toBe('nao')
    expect(await exists()).toBe(false)
    await seed([])
    expect(await offlineDbState()).toBe('sim')
  })

  it('sem indexedDB.databases() ou com erro, responde incerto', async () => {
    vi.spyOn(indexedDB, 'databases').mockRejectedValue(new Error('x'))
    expect(await offlineDbState()).toBe('incerto')
  })

  it('sem IndexedDB no ambiente, não há banco', async () => {
    vi.stubGlobal('indexedDB', undefined)
    expect(await offlineDbState()).toBe('nao')
  })
})

describe('clearCacheRaw (plano B, sem o Dexie)', () => {
  it('sem IndexedDB no ambiente, termina sem erro', async () => {
    vi.stubGlobal('indexedDB', undefined)
    await expect(clearCacheRaw()).resolves.toBeUndefined()
  })

  it('registro sem dono chega a keep como objeto vazio e sai na limpeza total', async () => {
    await seed([{ key: 'a:1', user_id: 'a' }, { key: 'sem-dono' }, { key: 'b:1', user_id: 'b' }])
    await clearCacheRaw((e) => e.user_id !== 'a')
    expect(await keys()).toEqual(['b:1', 'sem-dono'])
    await clearCacheRaw()
    expect(await keys()).toEqual([])
  })

  it('keep que lança apaga o registro (na dúvida, sai)', async () => {
    await seed([{ key: 'a:1', user_id: 'a' }])
    await clearCacheRaw(() => { throw new Error('corrompido') })
    expect(await keys()).toEqual([])
  })

  it('banco bloqueado por outra aba (onblocked) vira erro, sem Promise pendurada', async () => {
    const req = {} as IDBOpenDBRequest
    vi.spyOn(indexedDB, 'open').mockReturnValue(req)
    const result = clearCacheRaw()
    req.onblocked?.(new Event('blocked') as IDBVersionChangeEvent)
    await expect(result).rejects.toThrow('bloqueado')
  })

  it('sem resposta do banco, desiste no tempo-limite', async () => {
    vi.useFakeTimers()
    vi.spyOn(indexedDB, 'open').mockReturnValue({} as IDBOpenDBRequest)
    const result = clearCacheRaw()
    vi.advanceTimersByTime(RAW_CLEAR_TIMEOUT_MS)
    await expect(result).rejects.toThrow('demorou')
  })
})

it('freshEntry segue a validade do cache', () => {
  const now = Date.now()
  expect(freshEntry({ saved_at: new Date(now).toISOString() }, now)).toBe(true)
  expect(freshEntry({ saved_at: new Date(now - CACHE_TTL_MS - 1).toISOString() }, now)).toBe(false)
  expect(freshEntry({}, now)).toBe(false)
})
