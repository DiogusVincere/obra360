import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { condemnTab, resetTabForTests } from '@/services/pinnedUser'
import { db } from './db'
import { cachedRead, clearAllCache, clearUserCache } from './cache'

beforeEach(async () => { await db.cache.clear() })
afterEach(() => resetTabForTests())

/** Leitura que só termina quando o teste mandar (rede lenta). */
function slow<T>() {
  let done!: (v: T) => void
  const promise = new Promise<T>((resolve) => { done = resolve })
  return { promise, done }
}

it('aparelho sem espaço para a cópia: a leitura que o servidor atendeu chega à tela', async () => {
  const put = vi.spyOn(db.cache, 'put').mockRejectedValueOnce(new DOMException('Sem espaço', 'QuotaExceededError'))
  expect(await cachedRead('k', 'a', async () => 'dados DEMONSTRATIVOS')).toMatchObject({ value: 'dados DEMONSTRATIVOS', fromCache: false })
  put.mockRestore()
})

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

it('aba encerrada (Sair): a leitura que começa depois da limpeza não devolve a cópia ao aparelho', async () => {
  condemnTab()
  await clearUserCache('a')
  await cachedRead('k', 'a', async () => 'dados de A')
  expect(await db.cache.count()).toBe(0)
})

describe('recusa de uma leitura antiga', () => {
  const refusal = Object.assign(new Error('permission denied'), { code: '42501', status: 403 })
  /** Leitura que usou a cópia e ainda espera o servidor; `refuse` entrega a recusa. */
  async function waiting() {
    await cachedRead('k', 'a', async () => 'cópia')
    let refuse!: (err: unknown) => void
    const onLateRefusal = vi.fn()
    const answer = new Promise<string>((_resolve, reject) => { refuse = reject })
    const old = await cachedRead('k', 'a', () => answer, undefined, undefined, { timeoutMs: 1, onLateRefusal })
    expect(old).toMatchObject({ value: 'cópia', fromCache: true })
    return { onLateRefusal, refuse: async () => { refuse(refusal); await new Promise((resolve) => setTimeout(resolve, 20)) } }
  }

  it('não apaga a cópia nova que o servidor já autorizou', async () => {
    const { onLateRefusal, refuse } = await waiting()
    await cachedRead('k', 'a', async () => 'nova')
    await refuse()
    expect((await db.cache.get('a:k'))?.value).toBe('nova')
    expect(onLateRefusal).not.toHaveBeenCalled()
  })

  it('vale enquanto a leitura nova não teve resposta: a cópia sai e a tela é avisada', async () => {
    const { onLateRefusal, refuse } = await waiting()
    const pending = slow<string>()
    const newer = cachedRead('k', 'a', () => pending.promise, undefined, undefined, { timeoutMs: 1 })
    await refuse()
    expect(await db.cache.count()).toBe(0)
    expect(onLateRefusal).toHaveBeenCalledWith(refusal)
    pending.done('fim')
    await newer
  })
})
