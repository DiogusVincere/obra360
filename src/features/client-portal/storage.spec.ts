import { describe, expect, it, vi } from 'vitest'

vi.mock('@/services/supabase', () => ({ supabase: {} }))
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))

const { isUuid } = await import('./api')
const { safePdfFilename } = await import('./storage')

describe('utilitários de armazenamento e identificador do portal', () => {
  it('valida UUIDs antes de consultar o banco', () => {
    expect(isUuid('00000000-0000-7000-8000-000000000001')).toBe(true)
    expect(isUuid('nao-e-uuid')).toBe(false)
    expect(isUuid('')).toBe(false)
    expect(isUuid(null)).toBe(false)
  })

  it('gera nome de arquivo PDF seguro sem acentos ou caracteres inválidos', () => {
    expect(safePdfFilename('ART de Execução nº 001 (DEMONSTRATIVO)', 2)).toBe(
      'art-de-execucao-no-001-demonstrativo-v2.pdf',
    )
    expect(safePdfFilename('   ', 1)).toBe('documento-v1.pdf')
  })
})
