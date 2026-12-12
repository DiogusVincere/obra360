import { describe, expect, it } from 'vitest'
import { weightSummary } from './rules'

const fmt = (v: number) => String(v).replace('.', ',')

describe('weightSummary', () => {
  it('peso definido mostra peso e participação', () => {
    expect(weightSummary(2, 50, fmt)).toBe('peso 2 (50% do nível)')
  })
  it('peso 0 com participação (média simples) não mostra "peso 0"', () => {
    expect(weightSummary('0', 8.33, fmt)).toBe('média simples')
  })
  it('peso 0 sem participação (fora do cálculo ou irmãos com peso) mantém peso', () => {
    expect(weightSummary(0, 0, fmt)).toBe('peso 0 (0% do nível)')
    expect(weightSummary(0, null, fmt)).toBe('peso 0')
  })
})
