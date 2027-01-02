// @vitest-environment node
// Recusas do banco ao preparar e finalizar a exportação do RDO: espaço cheio chega à pessoa e o PDF recusado não fica órfão.
import { beforeAll, beforeEach, expect, it, vi } from 'vitest'

type Result = { data?: unknown; error?: { code: string; message: string } | null }
const state = { rpc: {} as Record<string, Result>, removed: [] as string[][] }

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u', is_anonymous: false } }, error: null }) },
    rpc: async (name: string) => ({ data: null, error: null, ...state.rpc[name] }),
    storage: {
      from: () => ({
        list: async () => ({ data: [{ name: 'display' }], error: null }),
        download: async () => ({ data: new Blob(['%PDF-1.7\nDEMONSTRATIVO\n%%EOF\n']), error: null }),
        remove: async (paths: string[]) => { state.removed.push(paths); return { error: null } },
        createSignedUrl: async () => ({ data: { signedUrl: 'https://x.test/p?t=1' }, error: null }),
      }),
    },
  }),
}))

type Handler = (request: Request) => Promise<Response>
let handler: Handler
beforeAll(async () => {
  const vars: Record<string, string> = { SUPABASE_URL: 'https://projeto.exemplo.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servidor', PROJECT_PDF_ALLOWED_ORIGIN: 'https://app.exemplo.test' }
  vi.stubGlobal('Deno', { env: { get: (name: string) => vars[name] }, serve: (h: Handler) => (handler = h) })
  await import('./index.ts')
}, 60_000)

const id = 'a0000000-0000-7000-8000-000000000001'
const reservation = { id, createdAt: '2027-01-01T00:00:00Z', source: null, canRender: true, leaseToken: id, pdfSha256: null }
beforeEach(() => { state.removed = []; state.rpc = { prepare_rdo_pdf: { data: reservation } } })
const call = () => handler(new Request('https://projeto.exemplo.test/functions/v1/rdo-pdf', {
  method: 'POST', headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
  body: JSON.stringify({ orgId: id, projectId: id, from: '2027-01-01', to: '2027-01-31' }),
}))
const full = 'O espaço de arquivos da sua empresa está cheio. Fale com o suporte.'

it('P0507 ao preparar: 409 com a mensagem do banco', async () => {
  state.rpc.prepare_rdo_pdf = { error: { code: 'P0507', message: full } }
  const response = await call()
  expect(response.status).toBe(409)
  expect(await response.json()).toEqual({ message: full })
})

it('finalização recusada com P0507: 409 com a mensagem e o PDF enviado é apagado', async () => {
  state.rpc.finalize_rdo_pdf = { error: { code: 'P0507', message: full } }
  const response = await call()
  expect(response.status).toBe(409)
  expect(await response.json()).toEqual({ message: full })
  expect(state.removed).toHaveLength(1)
})

it('falha passageira na finalização mantém o PDF para a nova tentativa', async () => {
  state.rpc.finalize_rdo_pdf = { error: { code: '57014', message: 'timeout' } }
  expect((await call()).status).toBe(502)
  expect(state.removed).toHaveLength(0)
})
