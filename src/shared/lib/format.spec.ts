import { describe, expect, it } from 'vitest'
import { formatBRL, formatDate, formatDateTime, onlyDigits } from './format'

describe('format pt-BR', () => {
  it('formata data em dd/mm/aaaa no fuso de São Paulo', () => {
    // 02:30 UTC de 02/01 ainda é 01/01 em São Paulo (UTC-3)
    expect(formatDate('2027-01-02T02:30:00Z')).toBe('01/01/2027')
  })
  it('formata data e hora', () => {
    expect(formatDateTime('2027-01-02T15:04:00Z')).toBe('02/01/2027, 12:04')
  })
  it('formata moeda BRL', () => {
    expect(formatBRL(1234.56).replace(/\s/g, ' ')).toBe('R$ 1.234,56')
  })
  it('vazio vira travessão', () => {
    expect(formatDate(null)).toBe('—')
    expect(formatBRL('')).toBe('—')
  })
  it('extrai dígitos', () => {
    expect(onlyDigits('12.345.678/0001-90')).toBe('12345678000190')
  })
})
