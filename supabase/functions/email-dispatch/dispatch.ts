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

// stop: a recusa vale para qualquer mensagem (chave, domínio, limite); o lote para aí.
export type SendResult = { ok: true } | { ok: false; code: string; retry: boolean; stop?: boolean }

export interface EmailProvider {
  send(message: Message): Promise<SendResult>
}

// A fila no banco: as cinco funções da migração 20261227000100, todas só do service_role.
export interface Queue {
  enqueue(): Promise<number>
  claim(lease: string, limit: number): Promise<Claimed[]>
  // Antes de chamar o provedor: falso se o pedido já não vale (reserva de outra execução ou destinatário revalidado).
  startSend(id: string, lease: string): Promise<boolean>
  markSent(id: string, lease: string): Promise<void>
  markFailed(id: string, lease: string, code: string, retry: boolean): Promise<void>
}

export type EmailConfig = { provider: 'resend' | 'smtp'; appName: string; from: string; appUrl: string }

const clean = (value: string) => value.replace(/[\r\n\t]+/g, ' ').trim()
const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// O nome da obra é texto livre de quem cadastra e sai num e-mail do produto: sem endereço de site clicável (phishing) e curto.
const MAX_PROJECT_NAME = 60
// Neutraliza sem apagar: sem "http(s)://" e com espaço depois de ponto colado a letra ("site. com"), o texto não vira link.
export function safeProjectName(name: string) {
  const text = clean(name).replace(/https?:\/\//gi, '').replace(/\.(?=\p{L})/gu, '. ')
  const chars = Array.from(text)
  return chars.length > MAX_PROJECT_NAME ? `${chars.slice(0, MAX_PROJECT_NAME - 1).join('').trimEnd()}…` : text
}

// FNV-1a de 32 bits: só distingue um endereço de outro na mesma linha da fila; não protege nada.
function fingerprint(value: string) {
  let hash = 0x811c9dc5
  for (const char of value.trim().toLowerCase()) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193)
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function buildMessage(config: EmailConfig, item: Claimed): Message {
  const app = clean(config.appName)
  const project = safeProjectName(item.project_name)
  const link = `${config.appUrl}/portal/obras/${item.project_id}`
  const why = `Você recebe este aviso porque acompanha esta obra no ${app}. Se não reconhece, pode ignorar esta mensagem.`
  const lines = [`Há uma nova atualização na obra ${project}.`, `Para ver, entre no ${app}: ${link}`, why]
  return {
    to: item.recipient_email,
    // Entre aspas: vírgula ou ponto no nome não quebram o cabeçalho.
    from: `"${app.replace(/[\\"]/g, '\\$&')}" <${config.from}>`,
    subject: `${app}: nova atualização na obra ${project}`,
    text: lines.join('\n\n'),
    html: `<p>Há uma nova atualização na obra <strong>${escapeHtml(project)}</strong>.</p>`
      + `<p>Para ver, entre no ${escapeHtml(app)}: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`
      + `<p>${escapeHtml(why)}</p>`,
    // Mesmo pedido, mesma chave: o provedor não envia duas vezes se a marca "enviado" se perder.
    // A chave segue o pedido e tudo do envio menos o nome da obra (destinatário, remetente, nome e endereço do produto): se
    // algum deles mudar, o provedor recebe um pedido novo; se só o nome da obra mudar, ele reconhece o pedido repetido
    // (ver providers.ts). A Resend não diz se guarda a chave de um pedido recusado: por isso a chave vai além do endereço.
    idempotencyKey: `${item.outbox_id}-${fingerprint([item.recipient_email, config.from, config.appName, config.appUrl].join('|'))}`,
  }
}

// Só a origem (https; http só no teste local com SMTP): query e fragmento são descartados; caminho ou usuário recusam.
function appOrigin(raw: string, provider: 'resend' | 'smtp') {
  if (!URL.canParse(raw)) return null
  const url = new URL(raw)
  if (url.protocol !== 'https:' && !(provider === 'smtp' && url.protocol === 'http:')) return null
  return url.username || url.password || url.pathname !== '/' ? null : url.origin
}

// Lê a configuração dos segredos. Sem tudo configurado devolve null: a função não envia e não quebra.
export function readConfig(env: (name: string) => string | undefined): EmailConfig | null {
  const provider = env('EMAIL_PROVIDER')?.trim() === 'smtp' ? 'smtp' : 'resend'
  const from = env('EMAIL_FROM_ADDRESS')?.trim()
  const appUrl = appOrigin(env('EMAIL_APP_URL')?.trim() ?? '', provider)
  const appName = env('EMAIL_APP_NAME')?.trim()
  const hasKey = provider === 'smtp' ? !!env('EMAIL_SMTP_URL')?.trim() : !!env('RESEND_API_KEY')?.trim()
  if (!hasKey || !from || !appName || !appUrl || !/^[^\s<>@]+@[^\s<>@]+$/.test(from)) return null
  return { provider, appName, from, appUrl }
}

// stopped: o provedor recusou o lote inteiro (chave, domínio ou limite); só o código, sem texto do provedor. O lote
// pode ter enviado alguns antes da recusa (sent > 0).
type Counts = { queued: number; sent: number; failed: number; unrecorded: number }
export type Summary = { status: 'not_configured' } | ({ status: 'ok' } & Counts) | ({ status: 'stopped'; stopped: string } & Counts)

// 502 só quando o provedor recusou o lote todo, para o agendador (net._http_response) mostrar a falha.
export const responseStatus = (summary: Summary) => (summary.status === 'stopped' ? 502 : 200)

// Abaixo do limite de tempo da Edge Function; o que sobrar sai na próxima execução do agendador.
// A janela de 48 h de app.email_enqueue_updates é de propósito (migração 20261227, ADR-0015): atualização mais antiga que isso,
// que o agendador não chegou a enfileirar, não é enviada depois.
const BUDGET_MS = 60_000

export async function dispatch(config: EmailConfig | null, queue: Queue, provider: EmailProvider | null,
  limit = 20): Promise<Summary> {
  if (!config || !provider) return { status: 'not_configured' }
  const queued = await queue.enqueue()
  const lease = crypto.randomUUID()
  const startedAt = Date.now()
  let sent = 0
  let failed = 0
  // Itens cujo estado o banco não confirmou: a reserva fica e vence sozinha, sem derrubar o resto do lote.
  let unrecorded = 0
  let started = 0
  let startErrors = 0
  let stopped: string | undefined
  // Um por vez: o banco revalida o destinatário logo antes de cada envio, e só quem começa a ser enviado gasta tentativa.
  for (let n = 0; n < limit && Date.now() - startedAt < BUDGET_MS; n++) {
    const [item] = await queue.claim(lease, 1)
    if (!item) break
    const may = await queue.startSend(item.outbox_id, lease).catch(() => null)
    if (may === null) {
      unrecorded++
      startErrors++
      continue
    }
    if (!may) continue
    started++
    const result = await provider.send(buildMessage(config, item)).catch((): SendResult =>
      ({ ok: false, code: 'provider_unreachable', retry: true }))
    try {
      if (result.ok) {
        await queue.markSent(item.outbox_id, lease)
        sent++
      } else {
        await queue.markFailed(item.outbox_id, lease, result.code, result.retry)
        failed++
      }
    } catch {
      unrecorded++
    }
    if (!result.ok && result.stop) {
      stopped = result.code
      break
    }
  }
  // Nada pôde ser iniciado por erro: a execução falha (502) para o agendador acusar; as reservas vencem e voltam.
  if (startErrors && !started) throw new Error('email_start_send: nenhum envio iniciado')
  const counts = { queued, sent, failed, unrecorded }
  return stopped ? { status: 'stopped', stopped, ...counts } : { status: 'ok', ...counts }
}
