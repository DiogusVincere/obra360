import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  afterFirstScreen, countPendingOps, handleNeedReload, handlePreloadError, initPwa, needRefresh, NO_SESSION_PENDING_MESSAGE,
  performUpdate, REGISTER_DELAY_MS, pendingPrompt, reloadBlocked, resetPwaForTests, RELOAD_TTL_MS, UNKNOWN_PENDING_MESSAGE,
  UNSAVED_EDITS_MESSAGE, type CountDeps,
} from './pwa'
import { isPortalPath } from '@/features/offline/db'

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) } as Storage
}
const ev = () => new Event('vite:preloadError', { cancelable: true })

describe('handlePreloadError', () => {
  it('recarrega uma vez e deixa o erro aparecer na repetição dentro do prazo', () => {
    const storage = memoryStorage()
    const reload = vi.fn()
    const first = ev()
    handlePreloadError(first, storage, reload, 1_000, true)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(first.defaultPrevented).toBe(true)
    const second = ev()
    handlePreloadError(second, storage, reload, 1_000 + RELOAD_TTL_MS - 1, true)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(second.defaultPrevented).toBe(false)
  })

  it('permite nova recarga depois do TTL', () => {
    const storage = memoryStorage()
    const reload = vi.fn()
    handlePreloadError(ev(), storage, reload, 1_000, true)
    handlePreloadError(ev(), storage, reload, 1_000 + RELOAD_TTL_MS, true)
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('offline: não recarrega nem consome o prazo', () => {
    const storage = memoryStorage()
    const reload = vi.fn()
    const e = ev()
    handlePreloadError(e, storage, reload, 1_000, false)
    expect(reload).not.toHaveBeenCalled()
    expect(e.defaultPrevented).toBe(false)
    handlePreloadError(ev(), storage, reload, 1_001, true)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('não recarrega se o sessionStorage falhar', () => {
    const reload = vi.fn()
    const broken = { getItem: () => { throw new Error('bloqueado') } } as unknown as Storage
    handlePreloadError(new Event('vite:preloadError'), broken, reload, 1, true)
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('handleNeedReload (versão nova assumiu o controle em todas as abas)', () => {
  afterEach(() => resetPwaForTests())
  it('aba sem edição aberta recarrega', () => {
    const reload = vi.fn()
    handleNeedReload(reload, () => false)
    expect(reload).toHaveBeenCalledOnce()
  })
  it('outra aba com rascunho sujo não recarrega: mostra o aviso e espera', () => {
    const reload = vi.fn()
    needRefresh.value = true
    handleNeedReload(reload, () => true)
    expect(reload).not.toHaveBeenCalled()
    expect(reloadBlocked.value).toBe(true)
    expect(needRefresh.value).toBe(false)
  })
  it('a aba que pediu a atualização recarrega mesmo com edição (a pessoa confirmou)', async () => {
    const reload = vi.fn()
    await performUpdate()
    handleNeedReload(reload, () => true)
    expect(reload).toHaveBeenCalledOnce()
  })
})

it('handlePreloadError não recarrega com edição aberta', () => {
  const reload = vi.fn()
  const event = ev()
  handlePreloadError(event, memoryStorage(), reload, 1_000, true, () => true)
  expect(reload).not.toHaveBeenCalled()
  expect(event.defaultPrevented).toBe(false)
})

describe('pendingPrompt', () => {
  it('null sem pendências', async () => {
    expect(await pendingPrompt({ countPending: async () => 0 })).toBeNull()
  })
  it('mensagem com a contagem', async () => {
    expect(await pendingPrompt({ countPending: async () => 2 })).toContain('Há 2 itens ainda não enviados')
    expect(await pendingPrompt({ countPending: async () => 1 })).toContain('Há 1 item ainda não enviado')
  })
  it('sem sessão: confirmação genérica, sem número', async () => {
    const message = await pendingPrompt({ countPending: async () => 'sem-sessao' })
    expect(message).toBe(NO_SESSION_PENDING_MESSAGE)
    expect(message).not.toMatch(/\d/)
  })
  it('edição não salva nesta tela: avisa que será perdida', async () => {
    expect(await pendingPrompt({ countPending: async () => 0, unsaved: () => true })).toBe(UNSAVED_EDITS_MESSAGE)
  })
  it('texto genérico quando a contagem falha', async () => {
    expect(await pendingPrompt({ countPending: async () => { throw new Error('x') } })).toBe(UNKNOWN_PENDING_MESSAGE)
  })
})

describe('countPendingOps', () => {
  const make = (over: Partial<CountDeps> = {}): CountDeps => ({
    dbExists: async () => true,
    isPortal: () => false,
    userId: async () => 'u1',
    countAll: vi.fn(async () => 5),
    countByUser: vi.fn(async () => 2),
    ...over,
  })
  it('com sessão conta só a pessoa atual', async () => {
    const d = make()
    expect(await countPendingOps(d)).toBe(2)
    expect(d.countAll).not.toHaveBeenCalled()
  })
  it('sem sessão não revela a contagem de outras contas, mas não diz 0', async () => {
    expect(await countPendingOps(make({ userId: async () => null }))).toBe('sem-sessao')
    expect(await countPendingOps(make({ userId: async () => null, countAll: async () => 0 }))).toBe(0)
  })
  it('sem banco devolve 0 sem consultar a sessão nem criar o banco', async () => {
    const userId = vi.fn(async () => 'u1')
    const d = make({ dbExists: async () => false, userId })
    expect(await countPendingOps(d)).toBe(0)
    expect(userId).not.toHaveBeenCalled()
    expect(d.countAll).not.toHaveBeenCalled()
  })
  it('sem como saber se o banco existe: 0 no portal, conta fora dele', async () => {
    expect(await countPendingOps(make({ dbExists: async () => 'unknown', isPortal: () => true }))).toBe(0)
    expect(await countPendingOps(make({ dbExists: async () => 'unknown' }))).toBe(2)
  })
})

describe('initPwa', () => {
  afterEach(() => { resetPwaForTests(); vi.restoreAllMocks() })
  it('é idempotente: chamar duas vezes registra um só listener', () => {
    const add = vi.spyOn(window, 'addEventListener')
    initPwa()
    initPwa()
    expect(add.mock.calls.filter(([t]) => t === 'vite:preloadError')).toHaveLength(1)
  })
})

describe('isPortalPath', () => {
  it('reconhece só /portal e filhos', () => {
    expect(isPortalPath('/portal')).toBe(true)
    expect(isPortalPath('/portal/obras/1')).toBe(true)
    expect(isPortalPath('/portalx')).toBe(false)
    expect(isPortalPath('/org/1/portal')).toBe(false)
  })
})

describe('afterFirstScreen (registro do SW depois da 1ª tela)', () => {
  afterEach(() => vi.useRealTimers())

  it('espera o load e a folga antes de rodar', () => {
    vi.useFakeTimers()
    const run = vi.fn()
    const listeners: Record<string, () => void> = {}
    const win = {
      document: { readyState: 'loading' },
      addEventListener: (name: string, fn: () => void) => { listeners[name] = fn },
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    } as unknown as Window
    afterFirstScreen(run, win)
    vi.advanceTimersByTime(REGISTER_DELAY_MS * 2)
    expect(run).not.toHaveBeenCalled()
    listeners.load?.()
    vi.advanceTimersByTime(REGISTER_DELAY_MS - 1)
    expect(run).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(run).toHaveBeenCalledOnce()
  })

  it('página já carregada: só a folga, e usa o momento ocioso quando existe', () => {
    vi.useFakeTimers()
    const run = vi.fn()
    const idle = vi.fn((fn: () => void) => fn())
    const win = {
      document: { readyState: 'complete' },
      addEventListener: vi.fn(),
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
      requestIdleCallback: idle,
    } as unknown as Window
    afterFirstScreen(run, win)
    vi.advanceTimersByTime(REGISTER_DELAY_MS)
    expect(idle).toHaveBeenCalledOnce()
    expect(run).toHaveBeenCalledOnce()
  })
})
