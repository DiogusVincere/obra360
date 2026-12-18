// US-18 · Envio do e-mail "nova atualização" (ADR-0015, proposto). Chamada só por agendador, com a service key.
// Desligado por padrão: sem os segredos de e-mail ou com app.email_settings.updates_enabled = false, responde 200 sem enviar.
// service_role só aqui, no servidor. A chave do provedor só existe no segredo desta função.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { timingSafeEqual } from 'node:crypto'
import { dispatch, readConfig, type Claimed, type Queue } from './dispatch.ts'
import { ResendProvider } from './providers.ts'
import { SmtpProvider } from './smtp.ts'

const encoder = new TextEncoder()
const fail = (message: string, status: number) => Response.json({ message }, { status })

function sameSecret(a: string, b: string) {
  const left = encoder.encode(a)
  const right = encoder.encode(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

// Só o código vai ao log: a mensagem do Postgres pode citar valores de colunas.
async function rpc<T>(server: SupabaseClient, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await server.rpc(name, args)
  if (error) throw new Error(`${name}: ${error.code ?? 'erro'}`)
  return data as T
}

const queueFor = (server: SupabaseClient): Queue => ({
  enqueue: () => rpc<number>(server, 'email_enqueue_updates'),
  claim: (lease, limit) => rpc<Claimed[]>(server, 'email_claim_batch', { p_lease: lease, p_limit: limit }),
  startSend: (id, lease) => rpc<boolean>(server, 'email_start_send', { p_outbox: id, p_lease: lease }),
  markSent: (id, lease) => rpc(server, 'email_mark_sent', { p_outbox: id, p_lease: lease }),
  markFailed: (id, lease, code, retry) =>
    rpc(server, 'email_mark_failed', { p_outbox: id, p_lease: lease, p_code: code, p_retry: retry }),
})

Deno.serve(async (request) => {
  if (request.method !== 'POST') return fail('Método inválido', 405)
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token || !sameSecret(token, serviceKey)) return fail('Sem permissão', 403)

  const config = readConfig((name) => Deno.env.get(name))
  const provider = !config ? null
    : config.provider === 'smtp' ? new SmtpProvider(Deno.env.get('EMAIL_SMTP_URL')!.trim())
    : new ResendProvider(Deno.env.get('RESEND_API_KEY')!.trim())
  const server = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } })
  try {
    return Response.json(await dispatch(config, queueFor(server), provider))
  } catch (error) {
    console.error('email-dispatch', error instanceof Error ? error.message : 'falha')
    return fail('Falha no envio', 502)
  }
})
