import { afterEach, describe, expect, it, vi } from 'vitest'
import { CLOUDFLARE_API, CloudflarePdfRenderer, PdfLimitError, PdfNotStartedError, rendererBase, trackRenderer } from './pdf-renderer.ts'

describe('limite da Cloudflare (429)', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const render = (body: string) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 429 })))
    return new CloudflarePdfRenderer('conta', 'token').render('<p>x</p>', { footer: '' })
  }
  it('cota diária esgotada: diz quando renova', async () => {
    const failure = render('{"success":false,"errors":[{"message":"Unable to create new browser: code: 429: message: Browser time limit exceeded for today"}]}')
    await expect(failure).rejects.toBeInstanceOf(PdfLimitError)
    await expect(failure).rejects.toThrow(/limite diário.*21h/)
  })
  it('limite por tempo (código 2001): pede para aguardar, sem falar em cota diária', async () => {
    const failure = render('{"errors":[{"code":2001,"message":"Rate limit exceeded"}],"success":false}')
    await expect(failure).rejects.toThrow(/Aguarde alguns segundos/)
    await expect(failure).rejects.not.toThrow(/diário/)
  })
  it('outras falhas seguem genéricas', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('erro', { status: 500 })))
    await expect(new CloudflarePdfRenderer('conta', 'token').render('<p>x</p>', { footer: '' }))
      .rejects.toThrow('Renderização de PDF indisponível')
  })
})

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

describe('navegador usado ou não (devolução da cota diária)', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  it('sem configuração ou sem conexão, a falha é de antes de usar o navegador', async () => {
    await expect(new CloudflarePdfRenderer('', '').render('<p>x</p>', { footer: '' })).rejects.toBeInstanceOf(PdfNotStartedError)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    await expect(new CloudflarePdfRenderer('conta', 'token').render('<p>x</p>', { footer: '' })).rejects.toBeInstanceOf(PdfNotStartedError)
  })
  it('tempo esgotado ou erro do serviço contam; limite do serviço e falha antes da chamada não', async () => {
    const failing = (error: Error) => trackRenderer({ render: async () => { throw error } })
    const timeout = Object.assign(new Error('timeout'), { name: 'TimeoutError' })
    let r = failing(timeout)
    expect(r.unused()).toBe(true)
    await r.render('', { footer: '' }).catch(() => undefined)
    expect(r.unused(timeout)).toBe(false)
    expect(r.unused(new Error('Renderização de PDF indisponível'))).toBe(false)
    expect(r.unused(new PdfLimitError('limite'))).toBe(true)
    r = failing(new PdfNotStartedError('x'))
    await r.render('', { footer: '' }).catch(() => undefined)
    expect(r.unused(new PdfNotStartedError('x'))).toBe(true)
  })
})
