// Login pelo código com o store de sessão de verdade: aba sem ninguém e aba com a cópia só para leitura aberta.
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { expectedUser, resetTabForTests, setExpectedUser } from '@/services/pinnedUser'
import { enterReadOnly, leaveReadOnly, recentRecoveryReload, unlockWrites, writesBlocked } from '@/features/offline/readOnlyMode'
import CodeSignIn from './CodeSignIn.vue'
import { saveNext } from './next'
import { useSessionStore } from './session'
import { resetTransitionForTests, switching } from './transition'

type Listener = (event: string, session: unknown) => void
const h = vi.hoisted(() => ({ listeners: new Set<(event: string, session: unknown) => void>(), current: null as unknown,
  next: null as unknown, replace: vi.fn(), goTo: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => ({ replace: h.replace }) }))
vi.mock('./navigation', async (original) => ({ ...await original<typeof import('./navigation')>(), goTo: h.goTo, currentPath: () => '/entrar' }))
vi.mock('@/features/offline/lazy', () => ({ clearCacheOnSignOut: vi.fn(), clearAllCacheLazy: vi.fn(), clearUserCacheLazy: vi.fn(), freezeQueue: vi.fn() }))
vi.mock('@/features/offline/cleanupBarrier', () => ({ cleanupBarrier: async () => undefined }))
vi.mock('@/services/supabase', () => ({
  AUTH_STORAGE_KEY: 'sb-teste-auth-token',
  supabase: { auth: {
    getSession: async () => ({ data: { session: h.current }, error: null }),
    onAuthStateChange: (cb: Listener) => { h.listeners.add(cb); return { data: { subscription: { unsubscribe: () => h.listeners.delete(cb) } } } },
    // Como o supabase-js: guarda a sessão e avisa os ouvintes antes de devolver a resposta.
    verifyOtp: async () => {
      h.current = h.next
      h.listeners.forEach((cb) => cb('SIGNED_IN', h.next))
      return { data: { session: h.next }, error: null }
    },
  } },
}))

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const DESTINO = '/org/1/obras/2/eap'
const session = (uid: string, email: string) => {
  const now = Math.floor(Date.now() / 1000)
  return { user: { id: uid, email }, access_token: `h.${btoa(JSON.stringify({ sub: uid, exp: now + 3600, iat: now }))}.s` }
}

beforeEach(() => {
  setActivePinia(createPinia())
  resetTabForTests(); resetTransitionForTests(); leaveReadOnly(); unlockWrites(); sessionStorage.clear()
  h.listeners.clear(); h.current = null; h.goTo.mockReset()
  // A tela de destino ainda está baixando: a navegação não termina logo.
  h.replace.mockReset().mockReturnValue(new Promise(() => undefined))
})
afterEach(() => { leaveReadOnly(); resetTransitionForTests() })

async function signInWithCode(uid: string, email: string) {
  const store = useSessionStore()
  await store.init()
  return async () => {
    h.next = session(uid, email)
    saveNext(DESTINO, undefined, undefined, email)
    const view = mount(CodeSignIn, { props: { email } })
    await view.get('input').setValue('123456')
    await view.get('form').trigger('submit')
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 20))
    return store
  }
}
function openReadOnlyCopy() {
  enterReadOnly({ uid: A, email: 'a@x.com', expiresAtMs: Date.now() - 60_000, iatMs: null })
  setExpectedUser(A)
}

it('aba sem ninguém: entra sem recarregar nem tratar como troca de conta, e vai ao destino guardado', async () => {
  const submit = await signInWithCode(A, 'a@x.com')
  const store = await submit()
  expect(store.user?.id).toBe(A)
  expect(expectedUser()).toBe(A)
  expect(writesBlocked.value).toBe(false)
  expect(switching.value).toBe(false)
  expect(h.goTo).not.toHaveBeenCalled()
  expect(h.replace).toHaveBeenCalledExactlyOnceWith(DESTINO)
})

it('cópia só para leitura, mesma pessoa: abre o destino em página nova, sem a recarga da recuperação ficar em /entrar', async () => {
  const submit = await signInWithCode(A, 'a@x.com')
  openReadOnlyCopy()
  await submit()
  // A página nova sai do modo só leitura. Uma recarga aqui voltaria a /entrar, com o destino já consumido.
  expect(recentRecoveryReload()).toBe(false)
  expect(h.goTo).toHaveBeenCalledExactlyOnceWith(DESTINO)
  expect(h.replace).not.toHaveBeenCalled()
  expect(switching.value).toBe(false)
})

it('cópia só para leitura, outra pessoa: a aba é trocada uma vez e vai ao início, sem mostrar a cópia', async () => {
  const submit = await signInWithCode(B, 'b@x.com')
  openReadOnlyCopy()
  const store = await submit()
  expect(switching.value).toBe(true)
  expect(store.session).toBeNull()
  expect(expectedUser()).toBe(A)
  expect(h.replace).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(h.goTo).toHaveBeenCalledExactlyOnceWith('/'))
})
