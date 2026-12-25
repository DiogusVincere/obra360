import { describe, expect, it, vi } from 'vitest'

const update = vi.hoisted(() => vi.fn())
vi.mock('@/services/supabase', () => ({
  supabase: { from: () => ({ update: () => ({ eq: () => ({ select: () => ({ single: update }) }) }) }) },
}))

const { canManageUsers, setCanValidate, setMemberStatus, validationWarning } = await import('./api')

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

describe('setCanValidate', () => {
  it('RLS que filtra a linha (nenhuma linha muda) vira erro, não sucesso', async () => {
    update.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116', message: 'JSON object requested' } })
    await expect(setCanValidate('m', true)).rejects.toThrow('não tem mais permissão')
    update.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116', message: 'JSON object requested' } })
    await expect(setCanValidate('m', true)).rejects.toMatchObject({ code: 'PGRST116' })
    update.mockResolvedValueOnce({ data: { id: 'm' }, error: null })
    await expect(setCanValidate('m', true)).resolves.toBeUndefined()
  })
})

describe('setMemberStatus', () => {
  it('o último administrador ativo: a recusa do banco vira texto claro, com a orientação', async () => {
    update.mockResolvedValueOnce({ data: null, error: { code: '23514', message: 'A organização precisa de ao menos um administrador ativo' } })
    await expect(setMemberStatus('m', 'revoked')).rejects.toThrow('única pessoa administradora ativa')
  })
  it('RLS que filtra a linha vira erro, não sucesso', async () => {
    update.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116', message: 'JSON object requested' } })
    await expect(setMemberStatus('m', 'suspended')).rejects.toThrow('não tem mais permissão')
  })
  it('outra recusa do banco passa como veio', async () => {
    update.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'Somente administradores reativam um membro suspenso ou removido' } })
    await expect(setMemberStatus('m', 'active')).rejects.toMatchObject({ message: 'Somente administradores reativam um membro suspenso ou removido' })
  })
})
