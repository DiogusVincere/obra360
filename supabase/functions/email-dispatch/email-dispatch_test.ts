// @vitest-environment node
// US-18: publicar → entrar na fila → enviar uma vez. A fila real (RLS, idempotência, cancelamento) é coberta no pgTAP
// 30_us18_email_nova_atualizacao.sql; aqui, o fluxo da função com uma fila em memória que repete a regra do banco.
import { describe, expect, it, vi } from 'vitest'
import { buildMessage, dispatch, readConfig, responseStatus, type Claimed, type EmailConfig, type EmailProvider, type Queue, type SendResult } from './dispatch.ts'
import { ResendProvider } from './providers.ts'

const config: EmailConfig = { provider: 'resend', appName: 'Produto DEMONSTRATIVO', from: 'avisos@exemplo.test',
  appUrl: 'https://app.exemplo.test' }

function memoryQueue(rows: Claimed[]) {
  const status = new Map(rows.map((row) => [row.outbox_id, 'pending']))
  const queue: Queue = {
    enqueue: async () => 0,
    claim: async (_lease, limit) => rows.filter((row) => status.get(row.outbox_id) === 'pending').slice(0, limit)
      .map((row) => (status.set(row.outbox_id, 'sending'), row)),
    startSend: async () => true,
    markSent: async (id) => void status.set(id, 'sent'),
    markFailed: async (id, _lease, _code, retry) => void status.set(id, retry ? 'pending' : 'failed'),
  }
  return { queue, status }
}

const item: Claimed = { outbox_id: 'a0000000-0000-7000-8000-000000000001', organization_id: 'o', project_id: 'p-1',
  project_name: 'Obra <b>DEMONSTRATIVA</b>\r\nBcc: x@y.test', recipient_email: 'cliente@exemplo.test' }

describe('e-mail nova atualização', () => {
  it('sem configuração não envia e não chama o banco', async () => {
    const enqueue = vi.fn(async () => 0)
    const send = vi.fn()
    expect(await dispatch(null, { ...memoryQueue([]).queue, enqueue }, { send })).toEqual({ status: 'not_configured' })
    expect(enqueue).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('exige segredos completos e URL e remetente válidos', () => {
    const env = { RESEND_API_KEY: 'k', EMAIL_FROM_ADDRESS: 'avisos@exemplo.test', EMAIL_APP_URL: 'https://app.exemplo.test/',
      EMAIL_APP_NAME: 'Produto' } as Record<string, string>
    expect(readConfig((name) => env[name])).toMatchObject({ provider: 'resend', appUrl: 'https://app.exemplo.test' })
    for (const missing of Object.keys(env)) {
      expect(readConfig((name) => (name === missing ? undefined : env[name]))).toBeNull()
    }
    expect(readConfig((name) => (name === 'EMAIL_APP_URL' ? 'javascript:alert(1)' : env[name]))).toBeNull()
    expect(readConfig((name) => (name === 'EMAIL_APP_URL' ? 'http://app.exemplo.test' : env[name]))).toBeNull()
    expect(readConfig((name) => (name === 'EMAIL_APP_URL' ? 'https://u@app.exemplo.test' : env[name]))).toBeNull()
    expect(readConfig((name) => (name === 'EMAIL_FROM_ADDRESS' ? 'a@b.c>, bcc@x.y' : env[name]))).toBeNull()
  })

  it('nome da obra longo é cortado e endereço de site no nome é neutralizado', () => {
    const long = buildMessage(config, { ...item, project_name: 'Residencial '.repeat(30) })
    expect(long.subject.length).toBeLessThan(config.appName.length + 90)
    expect(long.text).toContain('…')
    const phishing = buildMessage(config, { ...item, project_name: 'Atualize em https://falso.exemplo.test/login ou www.falso.test' })
    for (const part of [phishing.subject, phishing.text]) {
      expect(part).not.toContain('https://falso')
      expect(part).not.toMatch(/falso\.\S/)
    }
    expect(phishing.subject).toContain('falso. exemplo. test/login')
    expect(buildMessage(config, { ...item, project_name: 'Av.Brasil' }).subject).toContain('Av. Brasil')
    expect(buildMessage(config, { ...item, project_name: 'Edifício Solar 2.5' }).subject).toContain('Edifício Solar 2.5')
  })

  it('corpo só com nome do produto, nome da obra e link; sem quebra de linha no assunto', () => {
    const message = buildMessage(config, item)
    expect(message.subject).not.toMatch(/[\r\n]/)
    expect(message.text).toContain('https://app.exemplo.test/portal/obras/p-1')
    expect(message.text).toContain('Você recebe este aviso porque acompanha esta obra')
    expect(message.html).toContain('Você recebe este aviso porque acompanha esta obra')
    expect(message.html).not.toContain('<b>')
    expect(message.html).toContain('&lt;b&gt;')
    expect(`${message.text}${message.html}${message.subject}`).not.toContain(item.recipient_email)
    expect(message.idempotencyKey).toMatch(new RegExp(`^${item.outbox_id}-[0-9a-f]{8}$`))
    // Renomear a obra não muda a chave; trocar o endereço, sim.
    expect(buildMessage(config, { ...item, project_name: 'Outro nome' }).idempotencyKey).toBe(message.idempotencyKey)
    expect(buildMessage(config, { ...item, recipient_email: 'outro@exemplo.test' }).idempotencyKey).not.toBe(message.idempotencyKey)
    // Remetente, nome e endereço do produto também entram: corrigir a configuração depois de uma recusa gera pedido novo.
    for (const changed of [{ from: 'outro@exemplo.test' }, { appName: 'Outro' }, { appUrl: 'https://outro.exemplo.test' }]) {
      expect(buildMessage({ ...config, ...changed }, item).idempotencyKey).not.toBe(message.idempotencyKey)
    }
  })

  it('envia uma vez: a segunda execução não reenvia o que já saiu', async () => {
    const { queue, status } = memoryQueue([item])
    const send = vi.fn<EmailProvider['send']>(async () => ({ ok: true }))
    expect(await dispatch(config, queue, { send })).toMatchObject({ status: 'ok', sent: 1, failed: 0 })
    expect(await dispatch(config, queue, { send })).toMatchObject({ sent: 0 })
    expect(send).toHaveBeenCalledTimes(1)
    expect(status.get(item.outbox_id)).toBe('sent')
  })

  it('falha temporária volta à fila; permanente encerra; provedor que cai não derruba a execução', async () => {
    const { queue, status } = memoryQueue([item])
    await dispatch(config, queue, { send: async () => ({ ok: false, code: 'http_503', retry: true }) })
    expect(status.get(item.outbox_id)).toBe('pending')
    await dispatch(config, queue, { send: async () => { throw new Error('rede') } })
    expect(status.get(item.outbox_id)).toBe('pending')
    await dispatch(config, queue, { send: async () => ({ ok: false, code: 'http_422', retry: false }) })
    expect(status.get(item.outbox_id)).toBe('failed')
  })

  it('Resend: chave só no cabeçalho, idempotência por pedido, 429 e 5xx tentam de novo, 4xx não', async () => {
    const calls: { init: RequestInit }[] = []
    const reply = (status: number) => vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      calls.push({ init: init! })
      return new Response(null, { status })
    }) as unknown as typeof fetch
    const message = buildMessage(config, item)
    expect(await new ResendProvider('chave-fake', reply(200)).send(message)).toEqual({ ok: true })
    expect(calls[0]!.init.headers).toMatchObject({ Authorization: 'Bearer chave-fake', 'Idempotency-Key': message.idempotencyKey })
    expect(String(calls[0]!.init.body)).not.toContain('chave-fake')
    for (const status of [401, 403, 429]) {
      expect(await new ResendProvider('k', reply(status)).send(message))
        .toEqual({ ok: false, code: `http_${status}`, retry: true, stop: true })
    }
    expect(calls.at(-1)!.init.signal).toBeInstanceOf(AbortSignal)
    const conflict = (name: string) => (async () => Response.json({ name }, { status: 409 })) as typeof fetch
    expect(await new ResendProvider('k', conflict('invalid_idempotent_request')).send(message))
      .toEqual({ ok: true })
    const forbidden = (text: string) => (async () =>
      Response.json({ name: 'validation_error', message: text }, { status: 403 })) as typeof fetch
    expect(await new ResendProvider('k', forbidden('You can only send testing emails to your own email address (a@b.test).'))
      .send(message)).toEqual({ ok: false, code: 'recipient_not_allowed', retry: false })
    expect(await new ResendProvider('k', forbidden('The b.test domain is not verified.')).send(message))
      .toMatchObject({ code: 'http_403', stop: true })
    expect(await new ResendProvider('k', conflict('concurrent_idempotent_requests')).send(message))
      .toEqual({ ok: false, code: 'http_409', retry: true })
    expect(await new ResendProvider('k', reply(502)).send(message)).toMatchObject({ retry: true })
    expect(await new ResendProvider('k', reply(422)).send(message)).toEqual({ ok: false, code: 'http_422', retry: false })
  })

  it('recusa que vale para todos interrompe o lote sem tocar nos demais', async () => {
    const { queue, status } = memoryQueue([item, { ...item, outbox_id: 'b' }])
    const send = vi.fn<EmailProvider['send']>(async () => ({ ok: false, code: 'http_401', retry: true, stop: true }))
    const summary = await dispatch(config, queue, { send })
    expect(summary).toMatchObject({ status: 'stopped', sent: 0, failed: 1, stopped: 'http_401' })
    expect(responseStatus(summary)).toBe(502)
    expect(send).toHaveBeenCalledTimes(1)
    expect([...status.values()]).toEqual(['pending', 'pending'])
  })

  it('limite do provedor no meio do lote: o que saiu fica enviado, o resto volta à fila e a execução acusa 502', async () => {
    const { queue, status } = memoryQueue([item, { ...item, outbox_id: 'b' }, { ...item, outbox_id: 'c' }])
    const results: SendResult[] = [{ ok: true }, { ok: false, code: 'http_429', retry: true, stop: true }]
    const send = vi.fn<EmailProvider['send']>(async () => results.shift()!)
    const summary = await dispatch(config, queue, { send })
    expect(summary).toMatchObject({ status: 'stopped', sent: 1, failed: 1, stopped: 'http_429' })
    expect(responseStatus(summary)).toBe(502)
    expect([...status.values()]).toEqual(['sent', 'pending', 'pending'])
    expect(responseStatus({ status: 'ok', queued: 0, sent: 1, failed: 0, unrecorded: 0 })).toBe(200)
    expect(responseStatus({ status: 'not_configured' })).toBe(200)
  })

  it('reserva um por vez, logo antes de cada envio, até o limite', async () => {
    const { queue } = memoryQueue([item, { ...item, outbox_id: 'b' }, { ...item, outbox_id: 'c' }])
    const claim = vi.fn(queue.claim)
    const send = vi.fn<EmailProvider['send']>(async () => ({ ok: true }))
    expect(await dispatch(config, { ...queue, claim }, { send }, 2)).toMatchObject({ sent: 2 })
    expect(claim.mock.calls.map((call) => call[1])).toEqual([1, 1])
  })

  it('nome do remetente vai entre aspas, com escape', () => {
    expect(buildMessage({ ...config, appName: 'Obra, "A." \\ B' }, item).from)
      .toBe('"Obra, \\"A.\\" \\\\ B" <avisos@exemplo.test>')
  })

  it('link montado só com a origem; caminho recusa', () => {
    const env = (url: string) => (name: string) => ({ RESEND_API_KEY: 'k', EMAIL_FROM_ADDRESS: 'a@b.test',
      EMAIL_APP_NAME: 'P', EMAIL_APP_URL: url })[name]
    expect(readConfig(env('https://app.exemplo.test/?x=1#y'))?.appUrl).toBe('https://app.exemplo.test')
    expect(readConfig(env('https://app.exemplo.test/app'))).toBeNull()
  })

  it('falha ao gravar o resultado fica no item: o lote segue e a reserva permanece', async () => {
    const { queue, status } = memoryQueue([item, { ...item, outbox_id: 'b' }])
    const markSent = async (id: string, lease: string) => {
      if (id === item.outbox_id) throw new Error('banco')
      await queue.markSent(id, lease)
    }
    expect(await dispatch(config, { ...queue, markSent }, { send: async () => ({ ok: true }) }))
      .toMatchObject({ sent: 1, unrecorded: 1 })
    expect([...status.values()]).toEqual(['sending', 'sent'])
  })

  it('sem o começo confirmado pelo banco, o provedor não é chamado', async () => {
    const { queue } = memoryQueue([item])
    const send = vi.fn<EmailProvider['send']>()
    expect(await dispatch(config, { ...queue, startSend: async () => false }, { send })).toMatchObject({ status: 'ok', sent: 0 })
    expect(send).not.toHaveBeenCalled()
  })

  it('nenhum envio iniciado por erro: a execução falha e as reservas ficam', async () => {
    const { queue, status } = memoryQueue([item, { ...item, outbox_id: 'b' }])
    const startSend = async () => { throw new Error('banco') }
    await expect(dispatch(config, { ...queue, startSend }, { send: vi.fn() })).rejects.toThrow('email_start_send')
    expect([...status.values()]).toEqual(['sending', 'sending'])
  })

  it('erro em um só item não derruba a execução', async () => {
    const { queue } = memoryQueue([item, { ...item, outbox_id: 'b' }])
    const startSend = async (id: string) => { if (id === 'b') return true; throw new Error('banco') }
    expect(await dispatch(config, { ...queue, startSend }, { send: async () => ({ ok: true }) }))
      .toMatchObject({ status: 'ok', sent: 1, unrecorded: 1 })
  })
})
