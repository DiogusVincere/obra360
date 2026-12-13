import { describe, expect, it, vi } from 'vitest'

vi.mock('@/services/supabase', () => ({ supabase: { auth: { getSession: vi.fn(), onAuthStateChange: vi.fn() } } }))

describe('rotas do portal do cliente', () => {
  it('toda rota do portal tem meta.portal (senão a fila offline e o Dexie são ligados no portal)', async () => {
    const { router } = await import('./router')
    const portal = router.getRoutes().filter((r) => r.path.startsWith('/portal'))
    expect(portal.length).toBeGreaterThan(0)
    expect(portal.filter((r) => r.meta.portal !== true).map((r) => r.path)).toEqual([])
  })
})
