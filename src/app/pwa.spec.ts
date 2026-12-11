import { describe, expect, it, vi } from 'vitest'
import { handlePreloadError, requestUpdate, UNKNOWN_PENDING_MESSAGE } from './pwa'

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) } as Storage
}

describe('handlePreloadError', () => {
  it('recarrega só uma vez por sessão e deixa o erro aparecer na repetição', () => {
    const storage = memoryStorage()
    const reload = vi.fn()
    const first = new Event('vite:preloadError', { cancelable: true })
    handlePreloadError(first, storage, reload)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(first.defaultPrevented).toBe(true)
    const second = new Event('vite:preloadError', { cancelable: true })
    handlePreloadError(second, storage, reload)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(second.defaultPrevented).toBe(false)
  })

  it('não recarrega se o sessionStorage falhar', () => {
    const reload = vi.fn()
    const broken = { getItem: () => { throw new Error('bloqueado') } } as unknown as Storage
    handlePreloadError(new Event('vite:preloadError'), broken, reload)
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('requestUpdate', () => {
  const make = (countPending: () => Promise<number>, answer = true) =>
    ({ countPending, confirm: vi.fn(() => answer), update: vi.fn(async () => undefined) })

  it('atualiza sem perguntar quando não há pendências', async () => {
    const d = make(async () => 0)
    expect(await requestUpdate(d)).toBe(true)
    expect(d.confirm).not.toHaveBeenCalled()
    expect(d.update).toHaveBeenCalledTimes(1)
  })

  it('pergunta com a contagem quando há pendências e atualiza ao confirmar', async () => {
    const d = make(async () => 2)
    expect(await requestUpdate(d)).toBe(true)
    expect(d.confirm).toHaveBeenCalledWith(expect.stringContaining('Há 2 itens ainda não enviados'))
    expect(d.update).toHaveBeenCalledTimes(1)
  })

  it('cancelar não atualiza', async () => {
    const d = make(async () => 3, false)
    expect(await requestUpdate(d)).toBe(false)
    expect(d.update).not.toHaveBeenCalled()
  })

  it('usa texto genérico quando a contagem falha', async () => {
    const d = make(async () => { throw new Error('banco indisponível') })
    await requestUpdate(d)
    expect(d.confirm).toHaveBeenCalledWith(UNKNOWN_PENDING_MESSAGE)
    expect(d.update).toHaveBeenCalledTimes(1)
  })
})
