import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFFLINE_DB_NAME } from './rawDb'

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

describe('correções da revisão (portal, limpeza pendente, eventos de sessão)', () => {
  afterEach(() => {
    vi.doUnmock('./cache')
    vi.doUnmock('./boot')
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('portal em navegador sem indexedDB.databases(): limpa sem baixar o Dexie e sem criar o banco', async () => {
    const original = indexedDB.databases
    Object.defineProperty(indexedDB, 'databases', { value: undefined, configurable: true })
    const loaded = vi.fn()
    vi.doMock('./cache', () => { loaded(); return {} })
    try {
      const lazy = await import('./lazy')
      await lazy.clearAllCacheLazy()
      await lazy.pruneCacheLazy('cliente')
      expect(loaded).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(indexedDB, 'databases', { value: original, configurable: true })
    }
    expect(await exists()).toBe(false)
    expect(localStorage.getItem('obra360:limpeza-cache-pendente')).toBeNull()
  })

  it('limpeza pendente que falha no boot: a cópia do aparelho não é usada até limpar', async () => {
    const { db } = await import('./db')
    await db.cache.put({ key: 'equipe:rdo', user_id: 'equipe', value: 'velho', saved_at })
    localStorage.setItem('obra360:limpeza-cache-pendente', '1')
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new DOMException('indisponível', 'UnknownError') })
    const lazy = await import('./lazy')
    await lazy.runPendingCacheCleanup()
    open.mockRestore()
    expect(localStorage.getItem('obra360:limpeza-cache-pendente')).toBe('1')
    expect(localStorage.getItem('obra360:cache-nao-confiavel')).toBe('1')

    const { cachedRead } = await import('./cache')
    const offline = () => Promise.reject(new TypeError('Failed to fetch'))
    await expect(cachedRead('rdo', 'equipe', offline)).rejects.toThrow('Failed to fetch')

    await lazy.runPendingCacheCleanup()
    expect(localStorage.getItem('obra360:limpeza-cache-pendente')).toBeNull()
    expect(localStorage.getItem('obra360:cache-nao-confiavel')).toBeNull()
  })

  it('limpeza só em andamento (marca pendente, sem falha) não tira a cópia do usuário atual', async () => {
    const { db } = await import('./db')
    await db.cache.put({ key: 'equipe:rdo', user_id: 'equipe', value: 'copia', saved_at })
    localStorage.setItem('obra360:limpeza-cache-pendente', '1')
    const { cachedRead } = await import('./cache')
    const r = await cachedRead('rdo', 'equipe', () => Promise.reject(new TypeError('Failed to fetch')))
    expect(r).toMatchObject({ value: 'copia', fromCache: true })
  })

  it('ligar a fila durante a limpeza do login (marca pendente, sem falha) não apaga o cache', async () => {
    const { db } = await import('./db')
    await db.cache.put({ key: 'equipe:rdo', user_id: 'equipe', value: 'copia', saved_at })
    localStorage.setItem('obra360:limpeza-cache-pendente', '1')
    vi.doMock('./boot', () => ({ start: vi.fn() }))
    const lazy = await import('./lazy')
    await lazy.startOfflineQueue()
    expect(await db.cache.count()).toBe(1)
  })

  it('boot que falha não perde os eventos de sessão se o sync.ts foi carregado por outro caminho', async () => {
    vi.doMock('./boot', () => { throw new Error('chunk') })
    const lazy = await import('./lazy')
    await expect(lazy.startOfflineQueue()).rejects.toThrow()
    const controls = { flush: vi.fn(), resetSyncState: vi.fn() }
    lazy.noteSyncLoaded(controls as never)
    lazy.whenOfflineStarted((m) => m.resetSyncState())
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(controls.resetSyncState).toHaveBeenCalledOnce()
  })

  it('congelar a fila é imediato quando ela já está carregada; sem fila nesta aba não baixa nada', async () => {
    const lazy = await import('./lazy')
    expect(() => lazy.freezeQueue()).not.toThrow()
    const controls = { flush: vi.fn(), freezeSubmissions: vi.fn(), resetSyncState: vi.fn() }
    lazy.noteSyncLoaded(controls as never)
    lazy.freezeQueue()
    expect(controls.freezeSubmissions).toHaveBeenCalledOnce()
    expect(await exists()).toBe(false)
  })

  it('plano B do login respeita a validade: cópia vencida do próprio usuário também sai', async () => {
    const { db } = await import('./db')
    const old = new Date(Date.now() - 31 * 24 * 60 * 60_000).toISOString()
    await db.cache.bulkPut([
      { key: 'equipe:novo', user_id: 'equipe', value: 1, saved_at },
      { key: 'equipe:velho', user_id: 'equipe', value: 2, saved_at: old },
      { key: 'outra:x', user_id: 'outra', value: 3, saved_at },
    ])
    db.close()
    vi.resetModules()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.doMock('./cache', () => { throw new Error('Failed to fetch dynamically imported module') })
    const lazy = await import('./lazy')
    await lazy.pruneCacheLazy('equipe')
    vi.doUnmock('./cache')
    vi.resetModules()
    const fresh = await import('./db')
    expect((await fresh.db.cache.toArray()).map((c) => c.key)).toEqual(['equipe:novo'])
  })

  it('"Sair" desta aba limpa uma vez: o SIGNED_OUT logo depois não repete a limpeza', async () => {
    const { db } = await import('./db')
    await db.cache.put({ key: 'outra:x', user_id: 'outra', value: 1, saved_at })
    const lazy = await import('./lazy')
    await lazy.clearCacheOnSignOut('equipe')
    await lazy.clearAllCacheLazy()
    expect(await db.cache.count()).toBe(1)
    // Fora da janela do logout, o SIGNED_OUT limpa tudo.
    await lazy.clearAllCacheLazy()
    expect(await db.cache.count()).toBe(0)
  })
})

it('navegador sem indexedDB.databases(), fila desligada e cache já na aba: a limpeza cancela a leitura da conta que saiu', async () => {
  const original = indexedDB.databases
  Object.defineProperty(indexedDB, 'databases', { value: undefined, configurable: true })
  try {
    const lazy = await import('./lazy')
    const { cachedRead } = await import('./cache')
    const { db } = await import('./db')
    let answer!: (value: string) => void
    const read = cachedRead('rdo', 'sai', () => new Promise<string>((resolve) => { answer = resolve }))
    await Promise.resolve()
    await lazy.clearUserCacheLazy('sai')
    answer('dado de quem saiu')
    await read
    expect(await db.cache.count()).toBe(0)
  } finally {
    Object.defineProperty(indexedDB, 'databases', { value: original, configurable: true })
  }
})

describe('código da fila que falha ou pendura', () => {
  afterEach(() => {
    vi.doUnmock('./boot')
    // Nesta ordem: o espião do setTimeout devolve o relógio falso que ele cobria.
    vi.restoreAllMocks()
    vi.useRealTimers()
    localStorage.clear()
  })

  it.each(['online', 'intervalo'])('sem navegar, a fila liga sozinha na nova tentativa (%s)', async (trigger) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.doMock('./boot', () => { throw new Error('chunk') })
    // Só o ouvinte deste módulo: os testes anteriores deixam os seus na mesma janela.
    const listen = vi.spyOn(window, 'addEventListener')
    const lazy = await import('./lazy')
    await lazy.waitOfflineQueue()
    // Sem a fila, o indicador de envios ainda não é baixado: a falha dele seria definitiva nesta aba.
    expect(lazy.queueStarted.value).toBe(false)
    const online = listen.mock.calls.find(([type]) => type === 'online')![1] as () => void
    const start = vi.fn()
    vi.doMock('./boot', () => ({ start }))
    if (trigger === 'online') online()
    else vi.advanceTimersByTime(lazy.QUEUE_RETRY_MS)
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce())
    expect(lazy.queueStarted.value).toBe(true)
    // Ligada: nem o evento nem o intervalo disparam outra vez.
    online()
    vi.advanceTimersByTime(lazy.QUEUE_RETRY_MS)
    await lazy.waitOfflineQueue()
    expect(start).toHaveBeenCalledOnce()
  })

  it('código que nunca baixa (404 depois de um deploy): o intervalo entre as tentativas dobra', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.doMock('./boot', () => { throw new Error('404') })
    const lazy = await import('./lazy')
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const waits = () => timers.mock.calls.map(([, ms]) => ms).filter((ms) => ms! >= lazy.QUEUE_RETRY_MS)
    await lazy.startOfflineQueue().catch(() => undefined)
    expect(waits()).toEqual([30_000])
    vi.advanceTimersByTime(30_000)
    await vi.waitFor(() => expect(waits()).toEqual([30_000, 60_000]))
  })

  it('sessão encerrada enquanto o código da fila baixava: a fila não liga nesta aba', async () => {
    const start = vi.fn()
    let arrive!: () => void
    const pending = new Promise<void>((resolve) => { arrive = resolve })
    vi.doMock('./boot', async () => { await pending; return { start } })
    const lazy = await import('./lazy')
    const { condemnTab } = await import('@/services/pinnedUser')
    const loading = lazy.startOfflineQueue()
    condemnTab()
    arrive()
    await loading
    expect(start).not.toHaveBeenCalled()
    expect(lazy.queueStarted.value).toBe(false)
  })

  it('código pendurado: a navegação segue no limite, a próxima tela não espera de novo e a fila liga quando chegar', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const start = vi.fn()
    let arrive!: () => void
    const pending = new Promise<void>((resolve) => { arrive = resolve })
    vi.doMock('./boot', async () => { await pending; return { start } })
    const lazy = await import('./lazy')
    const opened = vi.fn()
    const first = lazy.waitOfflineQueue().then(opened)
    vi.advanceTimersByTime(lazy.QUEUE_WAIT_MS - 1)
    await Promise.resolve()
    expect(opened).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    await first
    expect(opened).toHaveBeenCalledOnce()
    await lazy.waitOfflineQueue()
    expect(start).not.toHaveBeenCalled()
    arrive()
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce())
  })

  it('limpeza que falha enquanto outra dá certo continua marcada para nova tentativa', async () => {
    const raw = await import('./rawDb')
    raw.markCacheCleanupPending()
    raw.unmarkCacheCleanupPending() // a outra limpeza terminou bem
    raw.markCacheUntrusted() // esta falhou depois
    const lazy = await import('./lazy')
    await lazy.runPendingCacheCleanup()
    expect(raw.cacheUntrusted()).toBe(false)
  })
})

describe('quando a fila liga (o cliente não baixa o Dexie nem passando pelo login)', () => {
  const ENTRY = ['/entrar', '/auth/callback', '/convite/abc', '/', '/perfil', '/org/o1']
  const start = vi.fn()
  beforeEach(() => { start.mockClear(); vi.doMock('./boot', () => ({ start })) })
  afterEach(() => { vi.doUnmock('./boot') })
  const visit = async (path: string, portal = false) => {
    const lazy = await import('./lazy')
    const databases = vi.spyOn(indexedDB, 'databases')
    await lazy.queueForRoute({ path, meta: portal ? { portal } : {} })
    // Na entrada a decisão não é esperada pela rota: aqui espera a consulta dos bancos e o que ela mandar carregar.
    await Promise.all(databases.mock.results.map((result) => result.value))
    await vi.dynamicImportSettled()
    databases.mockRestore()
    return lazy.queueStarted.value
  }

  it.each(ENTRY)('%s em aparelho sem banco: não liga a fila nem cria o banco', async (path) => {
    expect(await visit(path)).toBe(false)
    expect(start).not.toHaveBeenCalled()
    expect(await exists()).toBe(false)
  })

  it.each(ENTRY)('%s em aparelho que já tem banco: liga a fila, para enviar o que ficou guardado', async (path) => {
    const { db } = await import('./db')
    await db.open()
    await visit(path)
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce())
    expect((await import('./lazy')).queueStarted.value).toBe(true)
  })

  it('tela da obra liga a fila antes de abrir; portal nunca liga', async () => {
    expect(await visit('/portal/obras', true)).toBe(false)
    expect(await visit('/org/o1/obras/p1/eap')).toBe(true)
    expect(start).toHaveBeenCalledOnce()
  })
})
