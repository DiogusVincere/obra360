import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { Session } from '@supabase/supabase-js'

type Listener = (event: string, session: Session | null) => void
const h = vi.hoisted(() => ({ listener: null as null | ((e: string, s: unknown) => void), signOut: vi.fn(), path: '/org/1/obras/2/eap', goTo: vi.fn() }))

vi.mock('@/services/supabase', () => ({
  AUTH_STORAGE_KEY: 'sb-teste-auth-token',
  supabase: { auth: {
    getSession: async () => ({ data: { session: { user: { id: 'a', email: 'a@x.com' } } } }),
    onAuthStateChange: (cb: Listener) => { h.listener = cb as never; return { data: { subscription: { unsubscribe: vi.fn() } } } },
    signOut: (...args: unknown[]) => h.signOut(...args),
    signInWithOtp: vi.fn(),
  } },
}))
vi.mock('@/features/offline/lazy', () => ({ clearCacheOnSignOut: vi.fn(async () => undefined), clearAllCacheLazy: vi.fn(async () => undefined),
  clearUserCacheLazy: vi.fn(async () => undefined), freezeQueue: vi.fn() }))
vi.mock('@/features/offline/cleanupBarrier', () => ({ cleanupBarrier: async () => undefined }))
vi.mock('./navigation', () => ({ goTo: h.goTo, currentPath: () => h.path, onCallbackPage: () => h.path.startsWith('/auth/callback') }))

import { expectedUser, resetTabForTests } from '@/services/pinnedUser'
import { clearCacheOnSignOut, freezeQueue } from '@/features/offline/lazy'
import { useSessionStore } from './session'
import { onIdentityTransition, resetTransitionForTests, switching } from './transition'

const sess = (id: string, email = `${id}@x.com`) => ({ user: { id, email } }) as unknown as Session

beforeEach(async () => {
  setActivePinia(createPinia())
  resetTabForTests(); resetTransitionForTests(); sessionStorage.clear()
  h.goTo.mockReset(); h.signOut.mockReset(); h.signOut.mockResolvedValue({ error: null }); h.path = '/org/1/obras/2/eap'
  vi.mocked(freezeQueue).mockClear()
})
afterEach(() => vi.useRealTimers())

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
    expect(freezeQueue).toHaveBeenCalled()
    await vi.waitFor(() => expect(h.goTo).toHaveBeenCalledWith('/'))
  })

  it('aba sem ninguém que ganha usuário por login em outra aba recarrega (não herda convite aberto)', async () => {
    const { supabase } = await import('@/services/supabase')
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValueOnce({ data: { session: null }, error: null } as never)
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
    expect(freezeQueue).toHaveBeenCalled()
    expect(sessionStorage.getItem('obra360.postLoginNext')).toBeNull()
    expect(h.goTo).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(8000)
    await done
    expect(h.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(h.goTo).toHaveBeenCalledWith('/entrar')
  })

  it('signOut({ keepNext }): mantém o destino guardado (sair e pedir outro link); o sair normal continua apagando', async () => {
    sessionStorage.setItem('obra360.postLoginNext', '{"path":"/convite/x"}')
    const store = await started()
    await store.signOut({ keepNext: true })
    expect(sessionStorage.getItem('obra360.postLoginNext')).toBe('{"path":"/convite/x"}')
    expect(h.goTo).toHaveBeenCalledWith('/entrar')
  })

  it('signOut: guarda o trabalho das telas sob o dono antes de sair e não trava se o signOut local pendurar', async () => {
    vi.useFakeTimers()
    const hook = vi.fn()
    onIdentityTransition(hook)
    h.signOut.mockImplementation(() => new Promise(() => undefined)) // as duas chamadas penduram
    const store = await started()
    const done = store.signOut()
    await vi.advanceTimersByTimeAsync(11000)
    await done
    expect(hook).toHaveBeenCalledWith('a')
    expect(h.goTo).toHaveBeenCalledWith('/entrar')
  })

  it('signOut: só navega depois de limpar o cache de leitura, e o token sai do aparelho mesmo com o supabase-js travado', async () => {
    vi.useFakeTimers()
    localStorage.setItem('sb-teste-auth-token', JSON.stringify(sess('a')))
    h.signOut.mockImplementation(() => new Promise(() => undefined))
    let cleared = () => {}
    vi.mocked(clearCacheOnSignOut).mockImplementationOnce(() => new Promise<void>((resolve) => { cleared = resolve }))
    const store = await started()
    const done = store.signOut()
    await vi.advanceTimersByTimeAsync(1000)
    expect(clearCacheOnSignOut).toHaveBeenCalledWith('a')
    expect(h.signOut).not.toHaveBeenCalled()
    expect(h.goTo).not.toHaveBeenCalled()
    cleared()
    h.goTo.mockImplementationOnce(() => { expect(localStorage.getItem('sb-teste-auth-token')).toBeNull() })
    await vi.advanceTimersByTimeAsync(8000)
    await done
    expect(h.goTo).toHaveBeenCalledWith('/entrar')
    expect(h.goTo.mock.results[0]?.type).toBe('return')
  })

  it('signOut: não apaga o token de outra pessoa que entrou em outra aba durante a espera', async () => {
    const store = await started()
    localStorage.setItem('sb-teste-auth-token', JSON.stringify(sess('b')))
    await store.signOut()
    expect(localStorage.getItem('sb-teste-auth-token')).not.toBeNull()
    localStorage.clear()
  })

  it('signOut repetido (duplo clique) é ignorado', async () => {
    const store = await started()
    await store.signOut()
    await store.signOut()
    expect(h.goTo).toHaveBeenCalledTimes(1)
  })
})
