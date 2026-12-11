import { describe, expect, it, vi } from 'vitest'

const calls: string[] = []
vi.mock('@/services/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) } } }))
vi.mock('@/features/wbs/offline', () => ({ registerWbsHandlers: () => calls.push('wbs') }))
vi.mock('@/features/daily-reports/offline', () => ({ registerRdoHandlers: () => calls.push('rdo') }))
vi.mock('@/features/photos/offline', () => ({ registerPhotoHandlers: () => calls.push('fotos') }))
const provider = vi.hoisted(() => ({ fn: null as null | (() => Promise<string | null>) }))
vi.mock('./sync', () => ({
  flush: vi.fn(),
  resetSyncState: vi.fn(),
  setUserProvider: (p: () => Promise<string | null>) => { provider.fn = p; calls.push('usuario') },
  startSync: () => calls.push('sync'),
}))

describe('boot da fila offline', () => {
  it('registra o usuário e os handlers antes de ligar a sincronização', async () => {
    const { start } = await import('./boot')
    start()
    expect(calls).toEqual(['usuario', 'wbs', 'rdo', 'fotos', 'sync'])
    expect(await provider.fn?.()).toBe('u1')
  })
})
