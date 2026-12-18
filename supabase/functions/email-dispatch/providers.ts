// Provedores de e-mail atrás de EmailProvider (ADR-0015 §2): trocar de Resend para SES muda só este arquivo.
// A chave do provedor vem só do segredo da função. Nenhuma mensagem de erro do provedor é repassada ao log: pode citar o endereço.
import type { EmailProvider, Message, SendResult } from './dispatch.ts'

export class ResendProvider implements EmailProvider {
  constructor(private readonly apiKey: string, private readonly fetcher: typeof fetch = fetch) {}

  async send(message: Message): Promise<SendResult> {
    const reply = await this.fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': message.idempotencyKey,
      },
      body: JSON.stringify({ from: message.from, to: [message.to], subject: message.subject,
        text: message.text, html: message.html }),
    })
    await reply.body?.cancel()
    if (reply.ok) return { ok: true }
    // 429 e 5xx: tenta depois. Os demais 4xx (endereço ou domínio recusado, chave inválida) não melhoram sozinhos.
    const retry = reply.status === 429 || reply.status >= 500
    return { ok: false, code: `http_${reply.status}`, retry }
  }
}
