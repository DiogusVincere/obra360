import { describe, expect, it } from 'vitest'
import { CLOUDFLARE_API, rendererBase } from './pdf-renderer.ts'

const env = (values: Record<string, string>) => (name: string) => values[name]
const local = 'http://kong:8000'

describe('rendererBase', () => {
  it('sem a variável, usa a Cloudflare', () => {
    expect(rendererBase(env({ SUPABASE_URL: local }))).toBe(CLOUDFLARE_API)
  })
  it('pilha local e host local: usa o servidor falso', () => {
    expect(rendererBase(env({ SUPABASE_URL: local, CLOUDFLARE_PDF_API_BASE: 'http://host.docker.internal:5189' })))
      .toBe('http://host.docker.internal:5189')
    expect(rendererBase(env({ SUPABASE_URL: 'http://kong:8000/', CLOUDFLARE_PDF_API_BASE: 'http://127.0.0.1:5189/' })))
      .toBe('http://127.0.0.1:5189')
  })
  it.each([
    'http://127.0.0.1.exemplo.com:5189', 'http://localhost@exemplo.com', 'http://localhost:5189@exemplo.com',
    'https://localhost:5189', 'http://exemplo.com', 'http://user:senha@localhost:5189', 'http://localhost:5189/caminho',
    'http://localhost:5189/?x=1', 'ftp://localhost:5189', 'localhost:5189', 'não é endereço', '',
  ])('host ou formato hostil é ignorado: %s', (value) => {
    expect(rendererBase(env({ SUPABASE_URL: local, CLOUDFLARE_PDF_API_BASE: value }))).toBe(CLOUDFLARE_API)
  })
  it.each([
    'https://abcdefghijklmnopqrst.supabase.co', 'http://kong:8001', 'https://kong:8000', 'http://kong:8000/caminho',
    'http://kong.exemplo.com:8000', 'http://user@kong:8000', '',
  ])('fora da pilha local (SUPABASE_URL %s), a variável é ignorada', (supabase) => {
    expect(rendererBase(env({ SUPABASE_URL: supabase, CLOUDFLARE_PDF_API_BASE: 'http://127.0.0.1:5189' }))).toBe(CLOUDFLARE_API)
  })
})
