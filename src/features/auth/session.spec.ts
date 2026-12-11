import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { AuthApiError, AuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { db } from '@/features/offline/db'
import { leaveReadOnly, readOnlyOffline } from '@/features/offline/readOnlyMode'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const KEY = 'sb-test-auth-token'

type Listener = (event: string, session: Session | null) => void
const h = vi.hoisted(() => ({
  listener: null as null | Listener,
  freeze: vi.fn(),
  path: '/org/1/obras/2/eap',
  goTo: vi.fn(),
  getSession: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('@/services/supabase', () => ({
  AUTH_STORAGE_KEY: 'sb-test-auth-token',
  supabase: { auth: {
    getSession: (...args: unknown[]) => h.getSession(...args),
    onAuthStateChange: (cb: Listener) => { h.listener = cb; return { data: { subscription: { unsubscribe: vi.fn() } } } },
    signOut: (...args: unknown[]) => h.signOut(...args),
    signInWithOtp: vi.fn(),
  } },
}))
// Fila "ligada": whenOfflineStarted executa a ação na hora; a limpeza do cache segue real (fake-indexeddb).
vi.mock('@/features/offline/lazy', async (orig) => ({
  ...(await orig<typeof import('@/features/offline/lazy')>()),
  whenOfflineStarted: (action: (m: { freezeSubmissions: () => void }) => unknown) => { void action({ freezeSubmissions: h.freeze }) },
}))
vi.mock('@/features/offline/cleanupBarrier', () => ({ cleanupBarrier: async () => undefined }))
vi.mock('./navigation', () => ({ goTo: h.goTo, currentPath: () => h.path, onCallbackPage: () => h.path.startsWith('/auth/callback') }))

import { expectedUser, resetTabForTests } from '@/services/pinnedUser'
import { useSessionStore } from './session'
import { resetTransitionForTests, switching } from './transition'

const saveCache = (uid: string) => db.cache.put({ key: `${uid}:k`, user_id: uid, value: 1, saved_at: new Date().toISOString() })
const networkDown = () => h.getSession.mockResolvedValue({ data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) })
const jwt = (uid: string) => `h.${btoa(JSON.stringify({ sub: uid }))}.s`
const storeSession = (uid: string, expiresAt = Math.floor(Date.now() / 1000) - 60) => localStorage.setItem(KEY, JSON.stringify({ user: { id: uid, email: 'a@x.com' }, access_token: jwt(uid), refresh_token: 'r', expires_at: expiresAt }))
const sess = (id: string, email = `${id}@x.com`) => ({ user: { id, email } }) as unknown as Session

beforeEach(async () => {
  leaveReadOnly()
  localStorage.clear()
  await db.cache.clear()
  setActivePinia(createPinia())
  resetTabForTests(); resetTransitionForTests(); sessionStorage.clear()
  h.goTo.mockReset(); h.freeze.mockReset(); h.listener = null
  h.path = '/org/1/obras/2/eap'
  h.getSession.mockReset().mockResolvedValue({ data: { session: sess('a') }, error: null })
  h.signOut.mockReset().mockResolvedValue({ error: null })
})
afterEach(() => vi.useRealTimers())

describe('store de sessão: sem rede e login vencido', () => {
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
    h.getSession.mockResolvedValue({ data: { session: null }, error: null })
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    const s = useSessionStore()
    await s.init()
    expect(readOnlyOffline.value).toBe(false)
  })

  it('401/403 definitivo nunca vira só leitura, mesmo com navigator offline', async () => {
    storeSession(A); await saveCache(A)
    h.getSession.mockResolvedValue({ data: { session: null }, error: new AuthApiError('refresh_token_not_found', 400, 'refresh_token_not_found') })
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const s = useSessionStore()
    await s.init()
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    expect(readOnlyOffline.value).toBe(false)
  })

  it('sessão adulterada (sem tokens) não abre a cópia', async () => {
    localStorage.setItem(KEY, JSON.stringify({ user: { id: A } })); await saveCache(A); networkDown()
    const s = useSessionStore()
    await s.init()
    expect(readOnlyOffline.value).toBe(false)
  })

  it('mais de 7 dias depois do vencimento: não abre a cópia', async () => {
    storeSession(A, Math.floor(Date.now() / 1000) - 8 * 24 * 3600); await saveCache(A); networkDown()
    const s = useSessionStore()
    await s.init()
    expect(readOnlyOffline.value).toBe(false)
  })

  it('logout explícito no modo: apaga sessão guardada e cópia, nada fica visível', async () => {
    storeSession(A); await saveCache(A); networkDown()
    const s = useSessionStore()
    await s.init()
    await s.signOut()
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(await db.cache.count()).toBe(0)
    // O modo só termina com o recarregamento em /entrar; até lá as gravações seguem bloqueadas.
    expect(readOnlyOffline.value).toBe(true)
    expect(h.freeze).toHaveBeenCalled()
    expect(h.goTo).toHaveBeenCalledWith('/entrar')
  })

  it('logout offline com sessão ativa: cai para o encerramento local', async () => {
    h.signOut.mockResolvedValueOnce({ error: new AuthRetryableFetchError('Failed to fetch', 0) }).mockResolvedValueOnce({ error: null })
    const s = useSessionStore()
    await s.signOut()
    expect(h.signOut).toHaveBeenLastCalledWith({ scope: 'local' })
  })
})

async function started() {
  const store = useSessionStore()
  await store.init()
  return store
}

describe('transição de identidade no store de sessão', () => {
  it('A -> sem sessão -> B durante a espera: o dono da aba nunca é re-fixado e só há um reload', async () => {
    const store = await started()
    expect(expectedUser()).toBe('a')
    h.listener!('SIGNED_OUT', null)
    h.listener!('SIGNED_IN', sess('b'))
    expect(expectedUser()).toBe('a')
    expect(store.user?.id).toBe('a')
    await vi.waitFor(() => expect(h.goTo).toHaveBeenCalledTimes(1))
    expect(h.goTo.mock.calls[0]![0]).toContain('/entrar')
  })

  it('A -> B: a sessão em memória continua a de A (hooks e watchers não enxergam B) e a fila congela', async () => {
    const store = await started()
    h.listener!('SIGNED_IN', sess('b'))
    expect(store.user?.id).toBe('a')
    expect(switching.value).toBe(true)
    expect(h.freeze).toHaveBeenCalled()
    await vi.waitFor(() => expect(h.goTo).toHaveBeenCalledWith('/'))
  })

  it('aba sem ninguém que ganha usuário por login em outra aba recarrega (não herda convite aberto)', async () => {
    h.getSession.mockResolvedValue({ data: { session: null }, error: null })
    h.path = '/convite/TOKEN-DE-A'
    const store = await started()
    h.listener!('SIGNED_IN', sess('b'))
    expect(store.user).toBeNull()
    await vi.waitFor(() => expect(h.goTo).toHaveBeenCalledWith('/'))
  })

  it('mesmo usuário renovando o token não dispara nada', async () => {
    const store = await started()
    h.listener!('TOKEN_REFRESHED', sess('a'))
    expect(h.goTo).not.toHaveBeenCalled()
    expect(switching.value).toBe(false)
    expect(store.user?.id).toBe('a')
  })

  it('signOut: tela oculta, fila congelada e destino apagado ANTES de qualquer espera de rede; sai mesmo com a rede travada', async () => {
    vi.useFakeTimers()
    sessionStorage.setItem('obra360.postLoginNext', '{"path":"/x"}')
    h.signOut.mockImplementationOnce(() => new Promise(() => undefined)) // rede travada (só a 1a chamada)
    const store = await started()
    const done = store.signOut()
    expect(switching.value).toBe(true)
    expect(h.freeze).toHaveBeenCalled()
    expect(sessionStorage.getItem('obra360.postLoginNext')).toBeNull()
    expect(h.goTo).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(12000)
    await done
    expect(h.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(h.goTo).toHaveBeenCalledWith('/entrar')
  })

  it('signOut repetido (duplo clique) é ignorado', async () => {
    const store = await started()
    await store.signOut()
    await store.signOut()
    expect(h.goTo).toHaveBeenCalledTimes(1)
  })
})
