// US-18 · Lógica do envio do e-mail "nova atualização" (ADR-0015, proposto). Sem Deno, sem rede: provedor e banco entram por
// parâmetro, para o teste cobrir a ordem varredura → reserva → envio → marca. O corpo leva só o nome do produto, o nome
// da obra e o link do portal (que exige login): nada do texto da atualização, de fotos, valores ou pessoas.

export type Claimed = {
  outbox_id: string
  organization_id: string
  project_id: string
  project_name: string
  recipient_email: string
}

export type Message = { to: string; from: string; subject: string; text: string; html: string; idempotencyKey: string }

export type SendResult = { ok: true } | { ok: false; code: string; retry: boolean }

export interface EmailProvider {
  send(message: Message): Promise<SendResult>
}

// A fila no banco: as quatro funções da migração 20261226000100, todas só do service_role.
export interface Queue {
  enqueue(): Promise<number>
  claim(lease: string, limit: number): Promise<Claimed[]>
  markSent(id: string, lease: string): Promise<void>
  markFailed(id: string, lease: string, code: string, retry: boolean): Promise<void>
}

export type EmailConfig = { provider: 'resend' | 'smtp'; appName: string; from: string; appUrl: string }

const clean = (value: string) => value.replace(/[\r\n\t]+/g, ' ').trim()
const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function buildMessage(config: EmailConfig, item: Claimed): Message {
  const app = clean(config.appName)
  const project = clean(item.project_name)
  const link = `${config.appUrl}/portal/obras/${item.project_id}`
  const lines = [`Há uma nova atualização na obra ${project}.`, `Para ver, entre no ${app}: ${link}`]
  return {
    to: item.recipient_email,
    from: `${app} <${config.from}>`,
    subject: `${app}: nova atualização na obra ${project}`,
    text: lines.join('\n\n'),
    html: `<p>Há uma nova atualização na obra <strong>${escapeHtml(project)}</strong>.</p>`
      + `<p>Para ver, entre no ${escapeHtml(app)}: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
    // Mesmo pedido, mesma chave: o provedor não envia duas vezes se a marca "enviado" se perder.
    idempotencyKey: item.outbox_id,
  }
}

// Lê a configuração dos segredos. Sem tudo configurado devolve null: a função não envia e não quebra.
export function readConfig(env: (name: string) => string | undefined): EmailConfig | null {
  const provider = env('EMAIL_PROVIDER')?.trim() === 'smtp' ? 'smtp' : 'resend'
  const from = env('EMAIL_FROM_ADDRESS')?.trim()
  const appUrl = env('EMAIL_APP_URL')?.trim().replace(/\/+$/, '')
  const appName = env('EMAIL_APP_NAME')?.trim()
  const hasKey = provider === 'smtp' ? !!env('EMAIL_SMTP_URL')?.trim() : !!env('RESEND_API_KEY')?.trim()
  if (!hasKey || !from || !appName || !appUrl || !(provider === 'smtp' ? /^https?:\/\/[^/\s@]+$/ : /^https:\/\/[^/\s@]+$/).test(appUrl) || !/^[^\s<>@]+@[^\s<>@]+$/.test(from)) {
    return null
  }
  return { provider, appName, from, appUrl }
}

export type Summary = { status: 'not_configured' } | { status: 'ok'; queued: number; sent: number; failed: number }

export async function dispatch(config: EmailConfig | null, queue: Queue, provider: EmailProvider | null,
  limit = 20): Promise<Summary> {
  if (!config || !provider) return { status: 'not_configured' }
  const queued = await queue.enqueue()
  const lease = crypto.randomUUID()
  let sent = 0
  let failed = 0
  for (const item of await queue.claim(lease, limit)) {
    const result = await provider.send(buildMessage(config, item)).catch((): SendResult =>
      ({ ok: false, code: 'provider_unreachable', retry: true }))
    if (result.ok) {
      await queue.markSent(item.outbox_id, lease)
      sent++
    } else {
      await queue.markFailed(item.outbox_id, lease, result.code, result.retry)
      failed++
    }
  }
  return { status: 'ok', queued, sent, failed }
}
