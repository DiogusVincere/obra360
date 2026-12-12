import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.fn()
vi.mock('@/services/supabase', () => ({ supabase: { functions: { invoke } } }))
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))

const { rdoPdfStorage } = await import('./pdf')

const input = { orgId: 'ORG-DEMO', projectId: 'OBRA-DEMO', from: '2026-11-01', to: '2026-11-02' }
const prefix = '/storage/v1/object/sign/org-files/org/org-demo/project/obra-demo/rdo/'
const sha256 = 'a'.repeat(64)

describe('rdoPdfStorage.exportPeriod', () => {
  beforeEach(() => invoke.mockReset())

  it('chama a função rdo-pdf com o período e monta o link na origem do Supabase', async () => {
    invoke.mockResolvedValue({ data: { id: 'exp', path: `${prefix}exp/display?token=demo`, sha256 }, error: null })
    await expect(rdoPdfStorage.exportPeriod(input)).resolves.toEqual({
      url: `http://127.0.0.1:54321${prefix}exp/display?token=demo`, sha256,
    })
    expect(invoke).toHaveBeenCalledWith('rdo-pdf', { body: input })
  })

  it('mostra a mensagem em pt-BR devolvida pela função', async () => {
    const context = new Response(JSON.stringify({ message: 'Limite de exportações atingido. Tente mais tarde.' }), { status: 429 })
    invoke.mockResolvedValue({ data: null, error: Object.assign(new Error('FunctionsHttpError'), { context }) })
    await expect(rdoPdfStorage.exportPeriod(input)).rejects.toThrow('Limite de exportações atingido. Tente mais tarde.')
  })

  it('repassa o erro original quando a resposta não traz mensagem', async () => {
    const failure = Object.assign(new Error('Falha de rede DEMONSTRATIVA'), { context: new Response('sem json', { status: 502 }) })
    invoke.mockResolvedValue({ data: null, error: failure })
    await expect(rdoPdfStorage.exportPeriod(input)).rejects.toBe(failure)
  })

  it.each([
    ['caminho de outra obra', { id: 'exp', path: '/storage/v1/object/sign/org-files/org/org-demo/project/outra/rdo/exp/display?token=demo', sha256 }],
    ['id diferente do caminho', { id: 'outro', path: `${prefix}exp/display?token=demo`, sha256 }],
    ['link sem token', { id: 'exp', path: `${prefix}exp/display`, sha256 }],
    ['hash inválido', { id: 'exp', path: `${prefix}exp/display?token=demo`, sha256: 'xyz' }],
    ['caminho que troca a origem', { id: 'exp', path: `//evil.example${prefix}exp/display?token=demo`, sha256 }],
  ])('recusa %s', async (_, data) => {
    invoke.mockResolvedValue({ data, error: null })
    await expect(rdoPdfStorage.exportPeriod(input)).rejects.toThrow('Link do PDF inválido.')
  })
})
