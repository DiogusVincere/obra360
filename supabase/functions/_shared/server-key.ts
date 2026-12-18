// Chaves do Supabase nas Edge Functions. anon e service_role (JWT) serão descontinuadas no começo de 2027; as novas
// (sb_publishable_*, sb_secret_*) chegam em SUPABASE_PUBLISHABLE_KEYS e SUPABASE_SECRET_KEYS, um JSON por nome
// ("default" e as que forem criadas para a troca sem parada), e vão só no cabeçalho apikey. As duas formas funcionam juntas. Com a chave nova o gateway não valida nada
// (verify_jwt = false): toda autorização é feita aqui e na função.
import { timingSafeEqual } from 'node:crypto'

declare const Deno: { env: { get(name: string): string | undefined } }

export type Env = (name: string) => string | undefined
const denoEnv: Env = (name) => Deno.env.get(name)

// Todas as chaves do JSON, a "default" primeiro.
function newKeys(env: Env, variable: string): string[] {
  try {
    const all: unknown = JSON.parse(env(variable) ?? '')
    if (!all || typeof all !== 'object' || Array.isArray(all)) return []
    const named = all as Record<string, unknown>
    return [named.default, ...Object.values(named)].filter((key): key is string => typeof key === 'string' && key !== '')
  } catch {
    return []
  }
}

// Chave de servidor: a nova "default", senão outra nova, senão a antiga. Vazia faz o createClient falhar (a função não sobe sem chave).
export const serverKey = (env: Env = denoEnv) =>
  newKeys(env, 'SUPABASE_SECRET_KEYS')[0] ?? env('SUPABASE_SERVICE_ROLE_KEY') ?? ''

// Chave pública, para o cliente que age com a sessão do usuário.
export const publicKey = (env: Env = denoEnv) =>
  newKeys(env, 'SUPABASE_PUBLISHABLE_KEYS')[0] ?? env('SUPABASE_ANON_KEY') ?? ''

function same(given: string | null | undefined, expected: string | null | undefined) {
  if (!given || !expected) return false
  const encoder = new TextEncoder()
  const left = encoder.encode(given)
  const right = encoder.encode(expected)
  return left.length === right.length && timingSafeEqual(left, right)
}

const bearer = (request: Request) => request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]

// Chamada de agendador (ou da própria função): apikey com qualquer chave secreta nova, ou Bearer com a antiga (que vale
// enquanto estiver no ambiente). Sem chave, nega. Compara com todas, sem parar na primeira.
export function isSchedulerCall(request: Request, env: Env = denoEnv) {
  const apikey = request.headers.get('apikey')
  const withNew = newKeys(env, 'SUPABASE_SECRET_KEYS').map((key) => same(apikey, key)).includes(true)
  const withLegacy = same(bearer(request), env('SUPABASE_SERVICE_ROLE_KEY'))
  return withNew || withLegacy
}

// Cabeçalhos para a função chamar a si mesma.
export function schedulerHeaders(env: Env = denoEnv): Record<string, string> {
  const secret = newKeys(env, 'SUPABASE_SECRET_KEYS')[0]
  if (secret) return { apikey: secret }
  const legacy = serverKey(env)
  return { Authorization: `Bearer ${legacy}`, apikey: legacy }
}
