// Chaves do Supabase nas Edge Functions. anon e service_role (JWT) serão descontinuadas no começo de 2027; as novas
// (sb_publishable_*, sb_secret_*) chegam em SUPABASE_PUBLISHABLE_KEYS e SUPABASE_SECRET_KEYS, um JSON com a chave
// "default", e vão só no cabeçalho apikey. As duas formas funcionam juntas. Com a chave nova o gateway não valida nada
// (verify_jwt = false): toda autorização é feita aqui e na função.
import { timingSafeEqual } from 'node:crypto'

declare const Deno: { env: { get(name: string): string | undefined } }

export type Env = (name: string) => string | undefined
const denoEnv: Env = (name) => Deno.env.get(name)

function defaultKey(env: Env, variable: string): string | null {
  try {
    const key = JSON.parse(env(variable) ?? '')?.default
    return typeof key === 'string' && key ? key : null
  } catch {
    return null
  }
}

// Chave de servidor: a nova, se existir; senão a antiga. Vazia faz o createClient falhar (a função não sobe sem chave).
export const serverKey = (env: Env = denoEnv) =>
  defaultKey(env, 'SUPABASE_SECRET_KEYS') ?? env('SUPABASE_SERVICE_ROLE_KEY') ?? ''

// Chave pública, para o cliente que age com a sessão do usuário.
export const publicKey = (env: Env = denoEnv) =>
  defaultKey(env, 'SUPABASE_PUBLISHABLE_KEYS') ?? env('SUPABASE_ANON_KEY') ?? ''

function same(given: string | null | undefined, expected: string | null | undefined) {
  if (!given || !expected) return false
  const encoder = new TextEncoder()
  const left = encoder.encode(given)
  const right = encoder.encode(expected)
  return left.length === right.length && timingSafeEqual(left, right)
}

const bearer = (request: Request) => request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]

// Chamada de agendador (ou da própria função): apikey com a chave nova, ou Bearer com a antiga. Sem chave, nega.
export function isSchedulerCall(request: Request, env: Env = denoEnv) {
  return same(request.headers.get('apikey'), defaultKey(env, 'SUPABASE_SECRET_KEYS'))
    || same(bearer(request), env('SUPABASE_SERVICE_ROLE_KEY'))
}

// Cabeçalhos para a função chamar a si mesma.
export function schedulerHeaders(env: Env = denoEnv): Record<string, string> {
  const secret = defaultKey(env, 'SUPABASE_SECRET_KEYS')
  if (secret) return { apikey: secret }
  const legacy = serverKey(env)
  return { Authorization: `Bearer ${legacy}`, apikey: legacy }
}
