// @vitest-environment node
// Chaves novas e antigas do Supabase nas funções (verify_jwt = false): sem o gateway, cada index.ts é quem autoriza.
// Carrega as funções de verdade, com Deno e supabase-js simulados.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { isSchedulerCall, publicKey, schedulerHeaders, serverKey, type Env } from './server-key.ts'

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) =>
        ({ data: { user: token === 'sessao-usuario' ? { id: 'u', is_anonymous: false } : null }, error: null }),
    },
    rpc: async (name: string) => ({ data: name.startsWith('expired_') || name === 'data_exports_to_clean' ? [] : null, error: null }),
    storage: { from: () => ({}) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
  }),
}))

const vars: Record<string, string> = {
  SUPABASE_URL: 'https://projeto.exemplo.test',
  SUPABASE_ANON_KEY: 'chave-anon-antiga',
  SUPABASE_SERVICE_ROLE_KEY: 'chave-servidor-antiga',
  SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_teste"}',
  SUPABASE_SECRET_KEYS: '{"default":"sb_secret_teste"}',
  PROJECT_PDF_ALLOWED_ORIGIN: 'https://app.exemplo.test',
  PROJECT_PHOTO_ALLOWED_ORIGIN: 'https://app.exemplo.test',
  DATA_EXPORT_ALLOWED_ORIGIN: 'https://app.exemplo.test',
}
const names = ['project-pdf', 'project-photo', 'data-export', 'rdo-pdf', 'report-pdf', 'email-dispatch'] as const
type Handler = (request: Request) => Promise<Response>
const handlers = {} as Record<(typeof names)[number], Handler>

beforeAll(async () => {
  let last: Handler | undefined
  vi.stubGlobal('Deno', { env: { get: (name: string) => vars[name] }, serve: (handler: Handler) => (last = handler) })
  for (const name of names) {
    await import(`../${name}/index.ts`)
    handlers[name] = last!
  }
}, 60_000)

const id = 'a0000000-0000-7000-8000-000000000001'
const call = (name: (typeof names)[number], headers: Record<string, string>, body: object = {}, query = '') =>
  handlers[name](new Request(`https://projeto.exemplo.test/functions/v1/${name}${query}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  }))

const schedulerRoutes = [
  { name: 'project-pdf', body: {}, query: '?action=cleanup', ok: 200 },
  { name: 'project-photo', body: {}, query: '?action=cleanup', ok: 200 },
  { name: 'data-export', body: { action: 'cleanup' }, query: '', ok: 200 },
  { name: 'data-export', body: { action: 'continue', exportId: id }, query: '', ok: 202 },
  // Sem segredos de e-mail: responde 200 (not_configured) a quem tem a chave.
  { name: 'email-dispatch', body: {}, query: '', ok: 200 },
] as const

describe.each(schedulerRoutes)('agendador: $name $body.action$query', ({ name, body, query, ok }) => {
  const status = async (headers: Record<string, string>) => (await call(name, headers, body, query)).status

  it('nega sem credencial, com chave errada e com sessão de usuário', async () => {
    for (const headers of [
      {} as Record<string, string>,
      { Authorization: 'Bearer errada' },
      { apikey: 'errada' },
      { apikey: 'sb_publishable_teste' },
      { Authorization: 'Bearer sessao-usuario', apikey: 'chave-anon-antiga' },
      // A chave nova vale só no apikey; a antiga, só no Bearer.
      { Authorization: 'Bearer sb_secret_teste' },
      { apikey: 'chave-servidor-antiga' },
    ]) expect(await status(headers), JSON.stringify(headers)).toBe(403)
  })

  it('aceita a chave antiga no Bearer e a nova no apikey', async () => {
    expect(await status({ Authorization: 'Bearer chave-servidor-antiga' })).toBe(ok)
    expect(await status({ apikey: 'sb_secret_teste' })).toBe(ok)
  })
})

const userRoutes = [
  { name: 'project-pdf', body: { attachmentId: id } },
  { name: 'project-photo', body: {} },
  { name: 'data-export', body: { action: 'request', orgId: id } },
  { name: 'data-export', body: { action: 'links', exportId: id } },
  { name: 'rdo-pdf', body: {} },
  { name: 'report-pdf', body: { action: 'generate', reportId: id } },
  { name: 'report-pdf', body: { action: 'open', reportId: id } },
] as const

describe.each(userRoutes)('usuário: $name $body.action', ({ name, body }) => {
  it('exige sessão válida: chave de API sozinha ou no lugar da sessão não serve', async () => {
    for (const headers of [
      {} as Record<string, string>,
      { apikey: 'sb_secret_teste' },
      { apikey: 'sb_publishable_teste' },
      { Authorization: 'Bearer errada' },
      { Authorization: 'Bearer chave-anon-antiga' },
      { Authorization: 'Bearer chave-servidor-antiga' },
    ]) expect((await call(name, headers, body)).status, JSON.stringify(headers)).toBe(401)
  })

  it('a sessão do usuário passa da autenticação', async () => {
    const response = await call(name, { Authorization: 'Bearer sessao-usuario', apikey: 'sb_publishable_teste' }, body)
    expect(response.status).not.toBe(401)
  })
})

describe('anônimo', () => {
  it('report-pdf shared sem chave e com token inválido não encontra nada', async () => {
    expect((await call('report-pdf', {}, { action: 'shared', token: 'x' })).status).toBe(404)
  })

  it('data-export não aceita corpo grande antes de autenticar', async () => {
    expect((await call('data-export', {}, { action: 'cleanup', enchimento: 'x'.repeat(5000) })).status).toBe(401)
  })
})

describe('server-key', () => {
  const env = (values: Record<string, string>): Env => (name) => values[name]
  const request = (headers: Record<string, string>) => new Request('https://x.test', { headers })

  it('usa a chave nova quando existe; senão a antiga', () => {
    expect(serverKey(env(vars))).toBe('sb_secret_teste')
    expect(publicKey(env(vars))).toBe('sb_publishable_teste')
    for (const broken of ['', 'x', '{}', '{"default":""}', 'null', '"abc"', '["a"]']) {
      const old = env({ ...vars, SUPABASE_SECRET_KEYS: broken })
      expect(serverKey(old)).toBe('chave-servidor-antiga')
      expect(schedulerHeaders(old)).toEqual({ Authorization: 'Bearer chave-servidor-antiga', apikey: 'chave-servidor-antiga' })
    }
    expect(schedulerHeaders(env(vars))).toEqual({ apikey: 'sb_secret_teste' })
  })

  it('troca sem parada: a segunda chave nomeada vale, e sem a default ela assume', () => {
    const both = env({ ...vars, SUPABASE_SECRET_KEYS: '{"troca":"sb_secret_nova","default":"sb_secret_teste"}',
      SUPABASE_PUBLISHABLE_KEYS: '{"troca":"sb_publishable_nova"}' })
    for (const apikey of ['sb_secret_teste', 'sb_secret_nova']) expect(isSchedulerCall(request({ apikey }), both)).toBe(true)
    expect(isSchedulerCall(request({ apikey: 'sb_publishable_nova' }), both)).toBe(false)
    expect(serverKey(both)).toBe('sb_secret_teste')
    expect(publicKey(both)).toBe('sb_publishable_nova')
    const semDefault = env({ ...vars, SUPABASE_SECRET_KEYS: '{"troca":"sb_secret_nova"}' })
    expect(serverKey(semDefault)).toBe('sb_secret_nova')
    expect(schedulerHeaders(semDefault)).toEqual({ apikey: 'sb_secret_nova' })
    expect(isSchedulerCall(request({ apikey: 'sb_secret_teste' }), semDefault)).toBe(false)
  })

  it('chave ausente ou vazia nega sempre', () => {
    for (const values of [{}, { SUPABASE_SERVICE_ROLE_KEY: '', SUPABASE_SECRET_KEYS: '{"default":""}' }]) {
      expect(isSchedulerCall(request({}), env(values))).toBe(false)
      expect(isSchedulerCall(request({ apikey: '', Authorization: 'Bearer ' }), env(values))).toBe(false)
      expect(isSchedulerCall(request({ apikey: 'undefined', Authorization: 'Bearer undefined' }), env(values))).toBe(false)
    }
  })
})
