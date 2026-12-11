import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { cachedRead, clearAllCache, clearUserCache } from './cache'

beforeEach(async () => { await db.cache.clear() })

/** Leitura que só termina quando o teste mandar (rede lenta). */
function slow<T>() {
  let done!: (v: T) => void
  const promise = new Promise<T>((resolve) => { done = resolve })
  return { promise, done }
}

describe('época do cache de leitura', () => {
  it('leitura de A iniciada antes do logout não repõe dados depois da limpeza', async () => {
    const fetchA = slow<string>()
    const reading = cachedRead('k', 'a', () => fetchA.promise)
    await clearAllCache()
    fetchA.done('dados de A')
    expect((await reading).value).toBe('dados de A')
    expect(await db.cache.count()).toBe(0)
  })

  it('o mesmo vale para a limpeza só do usuário (Sair)', async () => {
    const fetchA = slow<string>()
    const reading = cachedRead('k', 'a', () => fetchA.promise)
    await clearUserCache('a')
    fetchA.done('x')
    await reading
    expect(await db.cache.count()).toBe(0)
  })

  it('leitura iniciada depois da limpeza grava normalmente', async () => {
    await clearAllCache()
    await cachedRead('k', 'b', async () => 'dados de B')
    expect((await db.cache.toArray()).map((c) => c.key)).toEqual(['b:k'])
  })
})
