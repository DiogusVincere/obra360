// Provedores de e-mail atrás de EmailProvider (ADR-0015 §2): trocar de Resend para SES muda só este arquivo.
// A chave do provedor vem só do segredo da função. Nenhuma mensagem de erro do provedor é repassada ao log: pode citar o endereço.
import type { EmailProvider, Message, SendResult } from './dispatch.ts'

// Menor que a reserva de 5 min no banco: a chamada desiste antes de outra execução poder pegar o mesmo pedido.
const TIMEOUT_MS = 20_000

export class ResendProvider implements EmailProvider {
  constructor(private readonly apiKey: string, private readonly fetcher: typeof fetch = fetch) {}

  async send(message: Message): Promise<SendResult> {
    const reply = await this.fetcher('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': message.idempotencyKey,
      },
      body: JSON.stringify({ from: message.from, to: [message.to], subject: message.subject,
        text: message.text, html: message.html }),
    })
    const body = reply.status === 409 || reply.status === 403
      ? (await reply.json().catch(() => null)) as { name?: string; message?: string } | null
      : void await reply.body?.cancel()
    if (reply.status === 409) {
      // Mesma chave com outro corpo. A chave leva destinatário, remetente, nome e endereço do produto (buildMessage), então só
      // mudou o nome da obra: o primeiro pedido, com a marca "enviado" perdida, foi aceito para o mesmo endereço. Conta como
      // enviado. Limite: a documentação da Resend não diz se um pedido recusado também guarda a chave; se guardar, e a obra
      // for renomeada antes da nova tentativa, o item conta como enviado sem ter saído.
      if (body?.name === 'invalid_idempotent_request') return { ok: true }
      // Primeiro pedido ainda em andamento (ou motivo desconhecido): tentar depois, com a mesma chave.
      return { ok: false, code: 'http_409', retry: true }
    }
    if (reply.ok) return { ok: true }
    // O Resend usa o mesmo nome (validation_error) para domínio não verificado e para destinatário não permitido no remetente
    // de teste; só a mensagem distingue [FATO: resend.com/docs/api-reference/errors, 18/12/2026]. Se ela mudar, vale a
    // recusa global, que não descarta nada.
    if (reply.status === 403 && body?.name === 'validation_error' && /only send testing emails/i.test(body.message ?? '')) {
      return { ok: false, code: 'recipient_not_allowed', retry: false }
    }
    const code = `http_${reply.status}`
    // 401/403 (chave vencida, domínio não verificado) e 429 (limite) valem para o lote inteiro.
    if (reply.status === 401 || reply.status === 403 || reply.status === 429) return { ok: false, code, retry: true, stop: true }
    // 5xx: tenta depois. Os demais 4xx (endereço recusado) não melhoram sozinhos.
    return { ok: false, code, retry: reply.status >= 500 }
  }
}
