import { describe, expect, it, vi } from 'vitest'

vi.mock('@/services/supabase', () => ({ supabase: {} }))

const { canManageUsers, validationWarning } = await import('./api')

describe('validationWarning (US-03)', () => {
  it('não alerta quem não valida', () => {
    expect(validationWarning(null, false)).toBeNull()
  })
  it('alerta quem valida sem registro profissional', () => {
    expect(validationWarning({ professional_council: null, council_number: null }, true)).toMatch(/CREA\/CAU\/CFT\/CRT/)
  })
  it('alerta quem valida com conselho mas sem número', () => {
    expect(validationWarning({ professional_council: 'CREA', council_number: null }, true)).not.toBeNull()
  })
  it('não alerta quem valida com registro completo', () => {
    expect(validationWarning({ professional_council: 'CREA', council_number: '123456' }, true)).toBeNull()
  })
})

describe('canManageUsers', () => {
  it('admin sempre gerencia', () => expect(canManageUsers('admin', false)).toBe(true))
  it('engenheiro só com a permissão', () => {
    expect(canManageUsers('engineer', true)).toBe(true)
    expect(canManageUsers('engineer', false)).toBe(false)
  })
  it('colaborador e cliente nunca', () => {
    expect(canManageUsers('collaborator', true)).toBe(false)
    expect(canManageUsers('client', true)).toBe(false)
  })
})
