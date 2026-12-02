import { describe, expect, it, vi } from 'vitest'

vi.mock('@/services/supabase', () => ({ supabase: {} }))

const { isActive } = await import('./api')

const base = { id: '1', title: 'Aviso', body: 'Texto', level: 'info', created_at: '', updated_at: '', created_by: '' }
const now = new Date('2026-12-01T12:00:00Z')

describe('isActive (avisos da plataforma)', () => {
  it('ativo sem data de saída', () => {
    expect(isActive({ ...base, starts_at: '2026-11-30T00:00:00Z', ends_at: null, archived_at: null }, now)).toBe(true)
  })
  it('ainda não começou', () => {
    expect(isActive({ ...base, starts_at: '2026-12-02T00:00:00Z', ends_at: null, archived_at: null }, now)).toBe(false)
  })
  it('já encerrou', () => {
    expect(isActive({ ...base, starts_at: '2026-11-01T00:00:00Z', ends_at: '2026-11-30T00:00:00Z', archived_at: null }, now)).toBe(false)
  })
  it('retirado do ar', () => {
    expect(isActive({ ...base, starts_at: '2026-11-30T00:00:00Z', ends_at: null, archived_at: '2026-12-01T00:00:00Z' }, now)).toBe(false)
  })
})
