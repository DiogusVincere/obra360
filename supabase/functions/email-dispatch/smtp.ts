// Fora de providers.ts de propósito: o teste (vitest) importa providers.ts e não resolve `npm:` do Deno.
import type { EmailProvider, Message, SendResult } from './dispatch.ts'

// Só para teste local com o Mailpit do Supabase local (EMAIL_SMTP_URL=smtp://host:porta). Não use em produção.
// shortcut: SMTP não tem chave de idempotência; se a função cair entre o servidor aceitar e o banco marcar "enviado", a
// mensagem pode sair de novo. Aceito porque é só teste local; para produção, o Resend (providers.ts).
export class SmtpProvider implements EmailProvider {
  constructor(private readonly url: string) {}

  async send(message: Message): Promise<SendResult> {
    const { createTransport } = await import('npm:nodemailer@6')
    const transport = createTransport(this.url)
    try {
      await transport.sendMail({ from: message.from, to: message.to, subject: message.subject,
        text: message.text, html: message.html })
      return { ok: true }
    } catch (error) {
      // Só o código: a mensagem do nodemailer pode citar o endereço.
      console.error('smtp', (error as { code?: string }).code ?? 'erro')
      return { ok: false, code: 'smtp_error', retry: true }
    } finally {
      transport.close()
    }
  }
}
