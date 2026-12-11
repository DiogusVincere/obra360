import { describe, expect, it } from 'vitest'
import { canOfferValidate, defaultCanValidate, inviteExpiryLabel, validateFullName, validateProfile } from './rules'

describe('validateFullName', () => {
  it('apara e aceita 2 a 120 caracteres', () => {
    expect(validateFullName('  Maria Souza  ')).toEqual({ ok: true, value: 'Maria Souza' })
    expect(validateFullName('Jo').ok).toBe(true)
    expect(validateFullName('x'.repeat(120)).ok).toBe(true)
  })
  it('recusa vazio, 1 caractere e mais de 120', () => {
    expect(validateFullName('   ').ok).toBe(false)
    expect(validateFullName(' A ').ok).toBe(false)
    expect(validateFullName('x'.repeat(121)).ok).toBe(false)
  })
})

describe('validateFullName: letras e normalização', () => {
  it('recusa nomes sem 2 letras', () => {
    for (const n of ['--', '12', 'A1', '\n\t', '1 2 3']) expect(validateFullName(n).ok).toBe(false)
  })
  it('normaliza espaços e controles como o banco', () => {
    expect(validateFullName('  Ana \n\t  Lima\u0007 ')).toEqual({ ok: true, value: 'Ana Lima' })
    expect(validateFullName('Zoé Ünal')).toEqual({ ok: true, value: 'Zoé Ünal' })
  })
})

describe('número do conselho', () => {
  it('exige ao menos um dígito', () => {
    expect(validateProfile({ fullName: 'Ana Lima', council: 'CREA', number: 'ABC', uf: 'SP' }).ok).toBe(false)
    expect(validateProfile({ fullName: 'Ana Lima', council: 'CREA', number: 'SP-123', uf: 'SP' }).ok).toBe(true)
  })
})

describe('"pode validar" no convite', () => {
  it('só oferece para engenheiro e administrador, marcado por padrão no engenheiro', () => {
    expect(canOfferValidate('engineer')).toBe(true)
    expect(canOfferValidate('collaborator')).toBe(false)
    expect(canOfferValidate('client')).toBe(false)
    expect(defaultCanValidate('engineer')).toBe(true)
    expect(defaultCanValidate('admin')).toBe(false)
  })
})

describe('validateProfile', () => {
  it('aceita registro vazio', () => {
    expect(validateProfile({ fullName: 'Ana Lima', council: '', number: '', uf: '' })).toEqual({
      ok: true, value: { full_name: 'Ana Lima', professional_council: null, council_number: null, council_uf: null },
    })
  })
  it('exige conselho, número e UF juntos', () => {
    expect(validateProfile({ fullName: 'Ana Lima', council: 'CREA', number: '', uf: 'SP' }).ok).toBe(false)
  })
  it('aceita registro completo e recusa UF inválida', () => {
    expect(validateProfile({ fullName: 'Ana Lima', council: 'CAU', number: ' A12345-6 ', uf: 'MG' })).toEqual({
      ok: true, value: { full_name: 'Ana Lima', professional_council: 'CAU', council_number: 'A12345-6', council_uf: 'MG' },
    })
    expect(validateProfile({ fullName: 'Ana Lima', council: 'CAU', number: '1', uf: 'XX' }).ok).toBe(false)
  })
})

describe('inviteExpiryLabel', () => {
  const fmt = (v: string) => `em ${v}`
  const now = new Date('2026-12-10T12:00:00Z')
  it('descreve o estado do convite', () => {
    expect(inviteExpiryLabel({ revoked_at: 'x', used_at: null, expires_at: '2026-12-20T00:00:00Z' }, now, fmt)).toBe('Cancelado')
    expect(inviteExpiryLabel({ revoked_at: null, used_at: 'x', expires_at: '2026-12-20T00:00:00Z' }, now, fmt)).toBe('Aceito')
    expect(inviteExpiryLabel({ revoked_at: null, used_at: null, expires_at: '2026-12-01T00:00:00Z' }, now, fmt)).toBe('Expirado')
    expect(inviteExpiryLabel({ revoked_at: null, used_at: null, expires_at: '2026-12-20T00:00:00Z' }, now, fmt)).toBe('Válido até em 2026-12-20T00:00:00Z')
  })
})
