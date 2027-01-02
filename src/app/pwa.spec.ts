import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  afterFirstScreen, handleNeedReload, initPwa, needRefresh, performUpdate, REGISTER_DELAY_MS, RELOAD_WAIT_MS, reloadBlocked, reloading,
  reloadPage, resetPwaForTests, UPDATE_CHECK_MS, watchVersionSwitch,
} from './pwa'
import {
  countPendingOps, NO_SESSION_PENDING_MESSAGE, pendingPrompt, UNKNOWN_PENDING_MESSAGE, UNSAVED_EDITS_MESSAGE, type CountDeps,
} from './updatePrompt'
import { effectScope } from 'vue'
import { trackUnsavedEdits } from '@/shared/lib/unsavedEdits'
import { warnBeforeUnload } from './unsavedGuard'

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
    await performUpdate(true)
    handleNeedReload(reload, () => true)
    expect(reload).toHaveBeenCalledOnce()
  })
})

it('texto digitado depois de confirmar, sem aceitar o descarte: não recarrega', async () => {
  const reload = vi.fn()
  await performUpdate()
  handleNeedReload(reload, () => true)
  expect(reload).not.toHaveBeenCalled()
  expect(reloadBlocked.value).toBe(true)
  resetPwaForTests()
})

describe('tela inerte enquanto a página recarrega', () => {
  afterEach(() => { resetPwaForTests(); vi.useRealTimers() })

  it('troca de versão que não acontece: a tela volta e o descarte confirmado deixa de valer', async () => {
    vi.useFakeTimers()
    await performUpdate(true)
    expect(reloading.value).toBe(true)
    vi.advanceTimersByTime(RELOAD_WAIT_MS)
    expect(reloading.value).toBe(false)
    // Troca futura, com texto novo na tela: não recarrega por cima.
    const reload = vi.fn()
    handleNeedReload(reload, () => true)
    expect(reload).not.toHaveBeenCalled()
    expect(reloadBlocked.value).toBe(true)
  })

  it('recarga automática: trava antes de recarregar; se a página não sair, volta e oferece "Recarregar"', () => {
    vi.useFakeTimers()
    needRefresh.value = true
    handleNeedReload(() => expect(reloading.value).toBe(true), () => false)
    expect(reloading.value).toBe(true)
    expect(reloadBlocked.value).toBe(false)
    vi.advanceTimersByTime(RELOAD_WAIT_MS)
    expect(reloading.value).toBe(false)
    expect(needRefresh.value).toBe(false)
    expect(reloadBlocked.value).toBe(true)
  })

  it('aba que não pode recarregar volta na hora', async () => {
    await performUpdate()
    handleNeedReload(vi.fn(), () => true)
    expect(reloading.value).toBe(false)
  })

  it('descarte confirmado: o navegador não pergunta de novo', async () => {
    const scope = effectScope()
    scope.run(() => trackUnsavedEdits(() => true))
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true })
      warnBeforeUnload(event as BeforeUnloadEvent)
      return event.defaultPrevented
    }
    expect(leave()).toBe(true)
    await performUpdate(true)
    expect(leave()).toBe(false)
    scope.stop()
  })

  it('"Recarregar": trava a tela limpa; com edição aberta, deixa livre para o navegador perguntar', () => {
    const reload = vi.fn()
    let dirty = true
    const scope = effectScope()
    scope.run(() => trackUnsavedEdits(() => dirty))
    reloadPage(reload)
    expect(reloading.value).toBe(false)
    dirty = false
    reloadPage(reload)
    expect(reloading.value).toBe(true)
    expect(reload).toHaveBeenCalledTimes(2)
    scope.stop()
  })
})

it('troca de versão feita por outra aba é ouvida mesmo sem o aviso "waiting"; na 1ª instalação, não', () => {
  const container = (controller: object | null) => Object.assign(new EventTarget(), { controller }) as unknown as ServiceWorkerContainer
  const onSwitch = vi.fn()
  const first = container(null)
  watchVersionSwitch(first, onSwitch)
  first.dispatchEvent(new Event('controllerchange'))
  expect(onSwitch).not.toHaveBeenCalled()
  const controlled = container({})
  watchVersionSwitch(controlled, onSwitch)
  controlled.dispatchEvent(new Event('controllerchange'))
  expect(onSwitch).toHaveBeenCalledOnce()
})

it('tela sempre à vista: a versão nova também é procurada de hora em hora', async () => {
  vi.useFakeTimers()
  vi.stubEnv('PROD', true)
  const update = vi.fn(async () => undefined)
  vi.doMock('virtual:pwa-register', () => ({
    registerSW: (o: { onRegisteredSW: (url: string, r: unknown) => void }) => { o.onRegisteredSW('/sw.js', { update }) },
  }))
  const sw = Object.assign(new EventTarget(), { controller: {} })
  Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true })
  try {
    initPwa()
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    vi.advanceTimersByTime(UPDATE_CHECK_MS)
    expect(update).toHaveBeenCalledTimes(2)
  } finally {
    Reflect.deleteProperty(navigator, 'serviceWorker')
    vi.doUnmock('virtual:pwa-register')
    vi.unstubAllEnvs()
    vi.useRealTimers()
    resetPwaForTests()
  }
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
    dbState: async () => 'sim',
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
  it('portal com a sessão da equipe no aparelho: avisa sem revelar o número', async () => {
    expect(await countPendingOps(make({ isPortal: () => true }))).toBe('sem-sessao')
    expect(await countPendingOps(make({ isPortal: () => true, countByUser: async () => 0 }))).toBe(0)
  })
  it('sem banco devolve 0 sem consultar a sessão nem criar o banco', async () => {
    const userId = vi.fn(async () => 'u1')
    const d = make({ dbState: async () => 'nao', userId })
    expect(await countPendingOps(d)).toBe(0)
    expect(userId).not.toHaveBeenCalled()
    expect(d.countAll).not.toHaveBeenCalled()
  })
  it('sem como saber se o banco existe: 0 no portal, conta fora dele', async () => {
    expect(await countPendingOps(make({ dbState: async () => 'incerto', isPortal: () => true }))).toBe(0)
    expect(await countPendingOps(make({ dbState: async () => 'incerto' }))).toBe(2)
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
