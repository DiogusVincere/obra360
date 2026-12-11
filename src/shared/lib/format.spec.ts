import { describe, expect, it } from 'vitest'
import { formatBRL, formatDate, formatDateTime, onlyDigits } from './format'

describe('format pt-BR', () => {
  it('formata data em dd/mm/aaaa no fuso de São Paulo', () => {
    expect(formatDate('2026-01-01T02:30:00Z')).toBe('31/12/2025')
  })
  it('formata data e hora', () => {
    expect(formatDateTime('2027-01-02T15:04:00Z')).toBe('02/01/2027, 12:04')
    expect(formatDateTime('2026-01-01T02:30:00Z')).toBe('31/12/2025, 23:30')
  })
  it.each([
    [1234.56, 'R$ 1.234,56'],
    [-1234.56, '-R$ 1.234,56'],
    [0, 'R$ 0,00'],
  ])('formata %s em BRL', (value, expected) => {
    expect(formatBRL(value).replace(/[\u00a0\u202f]/g, ' ')).toBe(expected)
  })
  it('vazio vira travessão', () => {
    expect(formatDate(null)).toBe('—')
    expect(formatBRL('')).toBe('—')
  })
  it('extrai dígitos', () => {
    expect(onlyDigits('12.345.678/0001-90')).toBe('12345678000190')
  })
})
