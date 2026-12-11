import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from './db'
import { CACHE_READ_TIMEOUT_MS, cachedRead, clearAllCache, clearUserCache } from './cache'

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

  describe('época + tempo-limite da leitura (#36 com #44)', () => {
    afterEach(() => { vi.useRealTimers() })

    it('resposta tardia, depois de o tempo-limite entregar a cópia e a época avançar, não grava no cache', async () => {
      await db.cache.put({ key: 'a:k', user_id: 'a', value: 'cópia antiga', saved_at: new Date().toISOString() })
      // Só o setTimeout é falso: o fake-indexeddb usa os outros temporizadores.
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const fetchA = slow<string>()
      const reading = cachedRead('k', 'a', () => fetchA.promise)
      await vi.advanceTimersByTimeAsync(CACHE_READ_TIMEOUT_MS)
      const result = await reading
      expect(result.fromCache).toBe(true)
      expect(result.value).toBe('cópia antiga')
      // Sessão vencida / limpeza: a época avança e o cache sai do aparelho.
      await clearAllCache()
      expect(await db.cache.count()).toBe(0)
      // A resposta pendurada chega só agora: a gravação é descartada.
      fetchA.done('dados novos de A')
      // setImmediate é do Node (fora dos tipos do app) e continua real: o setTimeout está falso neste teste.
      const tick = (globalThis as unknown as { setImmediate: (f: () => void) => void }).setImmediate
      for (let i = 0; i < 5; i++) await new Promise<void>((r) => tick(() => r()))
      expect(await db.cache.count()).toBe(0)
    })
  })
})

describe('poda do login (pruneCache) com leituras em curso', () => {
  it('a leitura do usuário atual segue e grava; a de outra pessoa para e não grava', async () => {
    const { pruneCache } = await import('./cache')
    const fetchA = slow<string>()
    const fetchB = slow<string>()
    const readingA = cachedRead('k', 'a', (signal) => new Promise<string>((resolve, reject) => {
      if (signal.aborted) reject(new DOMException('abortada', 'AbortError'))
      signal.addEventListener('abort', () => reject(new DOMException('abortada', 'AbortError')))
      void fetchA.promise.then(resolve)
    }))
    const readingB = cachedRead('k', 'b', (signal) => new Promise<string>((resolve, reject) => {
      if (signal.aborted) reject(new DOMException('abortada', 'AbortError'))
      signal.addEventListener('abort', () => reject(new DOMException('abortada', 'AbortError')))
      void fetchB.promise.then(resolve)
    }))
    // A recusa de B chega já na poda: a expectativa fica presa antes de qualquer await (sem rejeição solta).
    const bRefused = expect(readingB).rejects.toThrow()
    await pruneCache('a')
    fetchA.done('dados de A')
    fetchB.done('dados de B')
    await expect(readingA).resolves.toMatchObject({ value: 'dados de A', fromCache: false })
    await bRefused
    expect(await db.cache.get('a:k')).toMatchObject({ value: 'dados de A' })
    expect(await db.cache.get('b:k')).toBeUndefined()
  })
})
