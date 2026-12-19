import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/services/supabase', () => ({ supabase: { auth: { getSession: vi.fn(), onAuthStateChange: vi.fn() } } }))

describe('rotas do portal do cliente', () => {
  it('toda rota do portal tem meta.portal (senão a fila offline e o Dexie são ligados no portal)', async () => {
    const { router } = await import('./router')
    const portal = router.getRoutes().filter((r) => r.path.startsWith('/portal'))
    expect(portal.length).toBeGreaterThan(0)
    expect(portal.filter((r) => r.meta.portal !== true).map((r) => r.path)).toEqual([])
  })
})

describe('área da plataforma (/dev)', () => {
  beforeEach(() => { vi.resetModules(); window.history.replaceState(null, '', '/') })
  afterEach(() => vi.doUnmock('@/features/platform/api'))

  async function open(api: () => object) {
    vi.doMock('@/features/platform/api', api)
    const { createPinia, setActivePinia } = await import('pinia')
    setActivePinia(createPinia())
    const { useSessionStore } = await import('@/features/auth/session')
    useSessionStore().session = { user: { id: 'u', email: 'u@x.com' } } as never
    const { router } = await import('./router')
    await router.push('/dev')
    return router.currentRoute.value.path
  }

  it('administrador da plataforma entra', async () => {
    expect(await open(() => ({ isPlatformAdmin: async () => true }))).toBe('/dev')
  })
  it('quem não é administrador volta ao início', async () => {
    expect(await open(() => ({ isPlatformAdmin: async () => false }))).toBe('/')
  })
  it('arquivo da consulta que não baixa: nega', async () => {
    expect(await open(() => { throw new Error('Failed to fetch dynamically imported module') })).toBe('/')
  })
})
