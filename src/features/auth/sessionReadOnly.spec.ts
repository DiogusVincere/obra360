import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js'
import { db } from '@/features/offline/db'
import { leaveReadOnly, lockWrites, readOnlyChecking, readOnlyOffline, unlockWrites, writesBlocked } from '@/features/offline/readOnlyMode'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const KEY = 'sb-test-auth-token'

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
}))
vi.mock('@/services/supabase', () => ({ AUTH_STORAGE_KEY: 'sb-test-auth-token', supabase: { auth } }))

const page = vi.hoisted(() => ({ callback: false, path: '/org/1/obras/2/eap' }))
vi.mock('./navigation', () => ({ goTo: vi.fn(), currentPath: () => page.path, onCallbackPage: () => page.callback }))

import { isTabCondemned, resetTabForTests } from '@/services/pinnedUser'
import { resetTransitionForTests } from './transition'
import { goTo } from './navigation'
import { REFRESH_LIMIT_MS, useSessionStore } from './session'

const saveCache = (uid: string) => db.cache.put({ key: `${uid}:k`, user_id: uid, value: 1, saved_at: new Date().toISOString() })
const listener = () => (auth.onAuthStateChange.mock.lastCall as unknown as [(event: string, s: unknown) => void])[0]
const networkDown = () => auth.getSession.mockResolvedValue({ data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) })
const jwt = (uid: string, exp: number) => `h.${btoa(JSON.stringify({ sub: uid, exp, iat: exp - 3600 }))}.s`
const storeSession = (uid: string, expiresAt = Math.floor(Date.now() / 1000) - 60) => localStorage.setItem(KEY, JSON.stringify({ user: { id: uid, email: 'a@x.com' }, access_token: jwt(uid, expiresAt), refresh_token: 'r', expires_at: expiresAt }))

beforeEach(async () => {
  // As stores dos testes anteriores seguem vivas: sem isto, o aviso de "Sair" de um teste condenaria a aba do seguinte.
  vi.stubGlobal('BroadcastChannel', undefined)
  resetTabForTests(); resetTransitionForTests()
  leaveReadOnly()
  unlockWrites()
  localStorage.clear()
  sessionStorage.clear()
  page.callback = false
  page.path = '/org/1/obras/2/eap'
  await db.cache.clear()
  setActivePinia(createPinia())
  auth.getSession.mockReset()
  auth.signOut.mockReset().mockResolvedValue({ error: null })
})

describe('store de sessão: sem rede e login vencido', () => {
  it('renovação que demora: em 3 s mostra a cópia como "verificando" e a decisão vem do resultado', async () => {
    storeSession(A); await saveCache(A)
    // A renovação nunca responde dentro da abertura (o supabase-js levaria ~25 s).
    auth.getSession.mockReturnValue(new Promise(() => undefined))
    const s = useSessionStore()
    const t0 = Date.now()
    await s.init()
    expect(Date.now() - t0).toBeLessThan(5000)
    expect(readOnlyOffline.value).toBe(true)
    expect(readOnlyChecking.value).toBe(true)
  }, 10_000)

  it('retorno do link de login: troca do código lenta ou sem rede não mostra a conta anterior', async () => {
    storeSession(A); await saveCache(A)
    page.callback = true
    let exchange!: (value: unknown) => void
    auth.getSession.mockReturnValue(new Promise((resolve) => { exchange = resolve }))
    const s = useSessionStore()
    const opening = s.init()
    await new Promise((resolve) => setTimeout(resolve, 3_200))
    expect(s.user).toBeNull()
    expect(readOnlyOffline.value).toBe(false)
    exchange({ data: { session: { user: { id: B, email: 'b@x.com' }, access_token: jwt(B, Math.floor(Date.now() / 1000) + 3600) } }, error: null })
    await opening
    expect(s.user?.id).toBe(B)
    networkDown()
    setActivePinia(createPinia())
    await useSessionStore().init()
    expect(readOnlyOffline.value).toBe(false)
  }, 10_000)

  it('recarga de recuperação cancelada pela pessoa: a vigia continua e tenta de novo depois da janela', async () => {
    storeSession(A); await saveCache(A); networkDown()
    // Só a vigia desta store: as dos testes anteriores também ouvem "online".
    const watch = new Set<unknown>()
    const add = vi.spyOn(window, 'addEventListener').mockImplementation((type, fn) => { if (type === 'online') watch.add(fn) })
    const remove = vi.spyOn(window, 'removeEventListener').mockImplementation((type, fn) => { if (type === 'online') watch.delete(fn) })
    const online = () => watch.forEach((fn) => (fn as () => void)())
    // A recarga deixa a marca na aba; no jsdom a página segue aberta, como quando a pessoa cancela.
    const reloaded = () => vi.waitFor(() => expect(sessionStorage.length).toBe(1))
    const s = useSessionStore()
    await s.init()
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: A } } }, error: null })
    online()
    await reloaded()
    await new Promise((resolve) => setTimeout(resolve, 0))
    sessionStorage.clear()
    online()
    await reloaded()
    add.mockRestore()
    remove.mockRestore()
  })

  it('"Sair" avisado por outra aba: só apaga a sessão guardada de quem saiu', async () => {
    const channel = { onmessage: null as null | ((e: unknown) => void), postMessage: vi.fn() }
    vi.stubGlobal('BroadcastChannel', function () { return channel })
    for (const [stored, kept] of [[A, false], [B, true]] as const) {
      resetTabForTests(); leaveReadOnly(); setActivePinia(createPinia())
      storeSession(A); await saveCache(A); networkDown()
      await useSessionStore().init()
      storeSession(stored)
      channel.onmessage!({ data: { type: 'signout', uid: A } })
      expect(localStorage.getItem(KEY) !== null).toBe(kept)
    }
  })

  it('"Sair" avisado por outra aba: o aviso diz quem saiu e não mexe na aba de outra pessoa', async () => {
    const channel = { onmessage: null as null | ((e: unknown) => void), postMessage: vi.fn() }
    vi.stubGlobal('BroadcastChannel', function () { return channel })
    storeSession(B); await saveCache(B); networkDown()
    const s = useSessionStore()
    await s.init()
    expect(s.user?.id).toBe(B)
    channel.onmessage!({ data: { type: 'signout', uid: A } })
    expect(localStorage.getItem(KEY)).toContain(B)
    expect(isTabCondemned()).toBe(false)
    await s.signOut()
    expect(channel.postMessage).toHaveBeenCalledWith({ type: 'signout', uid: B })
  })

  it('Sair: não apaga a sessão de outra pessoa que entrou em outra aba durante a espera', async () => {
    storeSession(A); await saveCache(A); networkDown()
    const s = useSessionStore()
    await s.init()
    storeSession(B)
    await s.signOut()
    expect(localStorage.getItem(KEY)).toContain(B)
  })

  it('mostra a cópia do mesmo dono, só leitura', async () => {
    storeSession(A); await saveCache(A); networkDown()
    const s = useSessionStore()
    await s.init()
    expect(readOnlyOffline.value).toBe(true)
    expect(s.user?.id).toBe(A)
  })

  it('sem sessão guardada (logout explícito): não mostra o cache e vai ao fluxo normal', async () => {
    await saveCache(A); networkDown()
    const s = useSessionStore()
    await s.init()
    expect(readOnlyOffline.value).toBe(false)
    expect(s.user).toBeNull()
  })

  it('cache de outra conta: recusa', async () => {
    storeSession(A); await saveCache(B); networkDown()
    const s = useSessionStore()
    await s.init()
    expect(readOnlyOffline.value).toBe(false)
    expect(s.user).toBeNull()
  })

  it('refresh recusado com rede (sem erro de rede): não entra no modo', async () => {
    storeSession(A); await saveCache(A)
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    const s = useSessionStore()
    await s.init()
    expect(readOnlyOffline.value).toBe(false)
  })

  it('401/403 definitivo nunca vira só leitura, mesmo com navigator offline', async () => {
    storeSession(A); await saveCache(A)
    auth.getSession.mockResolvedValue({ data: { session: null }, error: new AuthApiError('refresh_token_not_found', 400, 'refresh_token_not_found') })
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const s = useSessionStore()
    await s.init()
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    expect(readOnlyOffline.value).toBe(false)
  })

  it('expires_at editado para o futuro (JWT vencido) não abre a cópia', async () => {
    const exp = Math.floor(Date.now() / 1000) - 600
    localStorage.setItem(KEY, JSON.stringify({ user: { id: A }, access_token: jwt(A, exp), refresh_token: 'r', expires_at: exp + 86400 }))
    await saveCache(A); networkDown()
    const s = useSessionStore()
    await s.init()
    expect(readOnlyOffline.value).toBe(false)
  })

  it('sessão com JWT vencido devolvida sem refresh: gravações ficam bloqueadas', async () => {
    const exp = Math.floor(Date.now() / 1000) - 600
    const session = { user: { id: A, email: 'a@x.com' }, access_token: jwt(A, exp), refresh_token: 'r', expires_at: exp + 86400 }
    localStorage.setItem(KEY, JSON.stringify(session))
    auth.getSession.mockResolvedValue({ data: { session }, error: null })
    const s = useSessionStore()
    await s.init()
    expect(writesBlocked.value).toBe(true)
    unlockWrites()
  })

  it('sessão adulterada (sem tokens) não abre a cópia', async () => {
    localStorage.setItem(KEY, JSON.stringify({ user: { id: A } })); await saveCache(A); networkDown()
    const s = useSessionStore()
    await s.init()
    expect(readOnlyOffline.value).toBe(false)
  })

  it('mais de 7 dias depois do vencimento: não abre a cópia', async () => {
    storeSession(A, Math.floor(Date.now() / 1000) - 8 * 24 * 3600); await saveCache(A); networkDown()
    await saveCache(B)
    await db.outbox.put({ op_id: 'envio', user_id: A, status: 'pending' } as never)
    const s = useSessionStore()
    await s.init()
    expect(readOnlyOffline.value).toBe(false)
    // A cópia vencida sai do aparelho já nesta abertura; a de outra conta e os envios pendentes ficam.
    expect((await db.cache.toArray()).map((c) => c.user_id)).toEqual([B])
    expect(await db.outbox.count()).toBe(1)
    await db.outbox.clear()
  })

  it('logout explícito no modo: apaga sessão guardada e cópia, nada fica visível', async () => {
    storeSession(A); await saveCache(A); networkDown()
    const s = useSessionStore()
    await s.init()
    const t0 = Date.now()
    await s.signOut()
    // Sai na hora, sem esperar o supabase-js: nenhuma chamada de signOut ao servidor.
    expect(auth.signOut).not.toHaveBeenCalled()
    expect(Date.now() - t0).toBeLessThan(1000)
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(await db.cache.count()).toBe(0)
    // O modo só termina com o recarregamento em /entrar; até lá as gravações seguem bloqueadas.
    expect(readOnlyOffline.value).toBe(true)
  })

  it('rede lenta sem cópia utilizável: espera a renovação em vez de mandar a /entrar', async () => {
    storeSession(A)
    const fresh = Math.floor(Date.now() / 1000) + 3600
    const session = { user: { id: A, email: 'a@x.com' }, access_token: jwt(A, fresh), refresh_token: 'r2', expires_at: fresh }
    auth.getSession.mockReturnValue(new Promise((resolve) => setTimeout(() => resolve({ data: { session }, error: null }), 3500)))
    const s = useSessionStore()
    await s.init()
    expect(s.user?.id).toBe(A)
    expect(readOnlyOffline.value).toBe(false)
    expect(writesBlocked.value).toBe(false)
  }, 10_000)

  it('sessão recusada e já apagada pelo supabase-js, com a rede caindo em seguida: não abre a cópia', async () => {
    storeSession(A); await saveCache(A)
    auth.getSession.mockImplementation(async () => { localStorage.removeItem(KEY); return { data: { session: null }, error: null } })
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const s = useSessionStore()
    await s.init()
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    expect(readOnlyOffline.value).toBe(false)
  })

  it('relógio adiantado: token que acabou de vir do servidor não trava as gravações', async () => {
    storeSession(A, Math.floor(Date.now() / 1000) - 7200)
    // Para o aparelho, o token novo também parece vencido.
    const exp = Math.floor(Date.now() / 1000) - 60
    const session = { user: { id: A, email: 'a@x.com' }, access_token: jwt(A, exp), refresh_token: 'r2', expires_at: exp }
    auth.getSession.mockImplementation(async () => { listener()('TOKEN_REFRESHED', session); return { data: { session }, error: null } })
    const s = useSessionStore()
    await s.init()
    expect(writesBlocked.value).toBe(false)
    // Trava ligada por outra abertura: a renovação confirmada solta; a sessão só lida do aparelho, não.
    const emit = listener()
    lockWrites()
    emit('SIGNED_IN', session)
    expect(writesBlocked.value).toBe(true)
    emit('TOKEN_REFRESHED', session)
    expect(writesBlocked.value).toBe(false)
  })

  it('Sair no modo com renovação em curso: a sessão regravada durante a limpeza não fica no aparelho', async () => {
    storeSession(A); await saveCache(A); networkDown()
    const s = useSessionStore()
    await s.init()
    const clearing = vi.spyOn(db.cache, 'clear').mockImplementation((() => { storeSession(A); return Promise.resolve() }) as never)
    await s.signOut()
    expect(clearing).toHaveBeenCalled()
    clearing.mockRestore()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('sessão trocada por outra aba durante a abertura, com JWT vencido: gravações ficam bloqueadas', async () => {
    storeSession(A, Math.floor(Date.now() / 1000) - 7200)
    const exp = Math.floor(Date.now() / 1000) - 600
    const session = { user: { id: A, email: 'a@x.com' }, access_token: jwt(A, exp), refresh_token: 'r2', expires_at: exp + 86400 }
    auth.getSession.mockResolvedValue({ data: { session }, error: null })
    const s = useSessionStore()
    await s.init()
    expect(writesBlocked.value).toBe(true)
  })

  it('Sair durante a sondagem de recuperação: a página não recarrega com a sessão ainda guardada', async () => {
    storeSession(A); await saveCache(A); networkDown()
    const s = useSessionStore()
    await s.init()
    let renew!: (value: unknown) => void
    auth.getSession.mockReturnValue(new Promise((resolve) => { renew = resolve }))
    sessionStorage.clear()
    const probing = s.tryRecover()
    const leaving = s.signOut()
    renew({ data: { session: { user: { id: A } } }, error: null })
    await probing
    // Sem a marca de recuperação, a página não chegou a ser recarregada.
    expect(sessionStorage.length).toBe(0)
    await leaving
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('renovação que nunca responde e sem cópia: a abertura termina no limite; se responder depois, volta ao endereço', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      storeSession(A)
      auth.getSession.mockReturnValue(new Promise(() => undefined))
      const s = useSessionStore()
      const opening = s.init()
      await vi.advanceTimersByTimeAsync(REFRESH_LIMIT_MS - 1)
      expect(s.ready).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await opening
      expect(s.user).toBeNull()
      expect(readOnlyOffline.value).toBe(false)
      listener()('TOKEN_REFRESHED', { user: { id: A, email: 'a@x.com' }, access_token: jwt(A, Math.floor(Date.now() / 1000) + 3600) })
      await vi.advanceTimersByTimeAsync(2_000)
      expect(goTo).toHaveBeenCalledWith('/org/1/obras/2/eap')
    } finally { vi.useRealTimers() }
  })

  it('o endereço de volta passa por safeNext: retorno do link de acesso vira o início', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      page.path = '/auth/callback?code=abc'
      storeSession(A)
      auth.getSession.mockReturnValue(new Promise(() => undefined))
      const s = useSessionStore()
      const opening = s.init()
      await vi.advanceTimersByTimeAsync(REFRESH_LIMIT_MS - 1)
      expect(s.ready).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await opening
      expect(s.user).toBeNull()
      expect(readOnlyOffline.value).toBe(false)
      listener()('TOKEN_REFRESHED', { user: { id: A, email: 'a@x.com' }, access_token: jwt(A, Math.floor(Date.now() / 1000) + 3600) })
      await vi.advanceTimersByTimeAsync(2_000)
      expect(goTo).toHaveBeenCalledWith('/')
    } finally { vi.useRealTimers() }
  })

  it('logout offline com sessão ativa: cai para o encerramento local', async () => {
    auth.signOut.mockResolvedValueOnce({ error: new AuthRetryableFetchError('Failed to fetch', 0) }).mockResolvedValueOnce({ error: null })
    const s = useSessionStore()
    await s.signOut()
    expect(auth.signOut).toHaveBeenLastCalledWith({ scope: 'local' })
  })
})
