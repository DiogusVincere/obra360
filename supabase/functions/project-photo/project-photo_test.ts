// @vitest-environment node
// Respostas da função de fotos (status que o app usa para decidir entre tentar de novo e desistir).
// Carrega o index.ts de verdade, com Deno e supabase-js simulados.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type Result = { data?: unknown; error?: { code: string; message: string } | null }
const state = { rpc: {} as Record<string, Result> }

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u', is_anonymous: false } } }) },
    rpc: async (name: string) => ({ data: null, error: null, ...state.rpc[name] }),
    storage: { from: () => ({ upload: async () => ({ error: null }), remove: async () => ({ error: null }) }) },
    from: () => ({ select: () => ({ eq: function eq() { return this }, maybeSingle: async () => ({ data: null }) }) }),
  }),
}))

type Handler = (request: Request) => Promise<Response>
let handler: Handler
beforeAll(async () => {
  const vars: Record<string, string> = {
    SUPABASE_URL: 'https://projeto.exemplo.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servidor',
    PROJECT_PHOTO_ALLOWED_ORIGIN: 'https://app.exemplo.test',
  }
  vi.stubGlobal('Deno', { env: { get: (name: string) => vars[name] }, serve: (h: Handler) => (handler = h) })
  await import('./index.ts')
}, 60_000)
beforeEach(() => { state.rpc = { reserve_project_photo: { data: 'new' } } })

const id = 'a0000000-0000-7000-8000-000000000001'
const u16 = (n: number) => [n >> 8, n & 255]
const segment = (marker: number, body: number[]) => [0xff, marker, ...u16(body.length + 2), ...body]
const jpeg = (width: number, height: number, extra: number[] = [], trailer: number[] = []) => new Uint8Array([
  0xff, 0xd8, ...extra, ...segment(0xc0, [8, ...u16(height), ...u16(width), 1, 1, 0x11, 0]),
  ...segment(0xda, [1, 1, 0, 0, 63, 0]), 0x12, 0x34, 0xff, 0xd9, ...trailer])
const exif = segment(0xe1, [...Array.from('Exif\0\0', (c) => c.charCodeAt(0)), 1, 2, 3])
const hex = async (b: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>)), (x) => x.toString(16).padStart(2, '0')).join('')

const headers = { Authorization: 'Bearer t', Origin: 'https://app.exemplo.test' }
const meta = async (original: Uint8Array) => JSON.stringify({
  attachmentId: id, nodeId: id, sha256Original: await hex(original), hiddenWork: true, visible: false, locationText: 'Pavimento 1',
})
async function upload(original: Uint8Array) {
  const form = new FormData()
  form.set('meta', await meta(original))
  form.set('display', new File([jpeg(1920, 1080)], 'd.jpg', { type: 'image/jpeg' }))
  form.set('thumb', new File([jpeg(480, 270)], 't.jpg', { type: 'image/jpeg' }))
  form.set('original', new File([original as Uint8Array<ArrayBuffer>], 'o.jpg', { type: 'image/jpeg' }))
  return handler(new Request('https://projeto.exemplo.test/functions/v1/project-photo', {
    method: 'POST', body: form, headers: { ...headers, 'X-Org-Id': id, 'X-Project-Id': id, 'X-Attachment-Id': id },
  }))
}
const open = (variant = 'thumb') => handler(new Request('https://projeto.exemplo.test/functions/v1/project-photo', {
  method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ attachmentId: id, variant }),
}))

describe('abrir foto', () => {
  it('erro do banco ao achar a chave é falha passageira (502); sem permissão continua 404', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    state.rpc.photo_object_key = { error: { code: '57014', message: 'canceling statement due to statement timeout' } }
    expect((await open()).status).toBe(502)
    expect(log.mock.calls.flat().join(' ')).not.toContain('statement timeout')
    state.rpc.photo_object_key = { data: null }
    expect((await open()).status).toBe(404)
    log.mockRestore()
  })
})

describe('reserva recusada', () => {
  it('texto cru do Postgres não chega à pessoa; mensagem escrita de propósito chega', async () => {
    state.rpc.reserve_project_photo = { error: { code: '23514', message: 'new row violates check constraint "attachments_chk"' } }
    let response = await upload(jpeg(4000, 3000))
    expect(response.status).toBe(409)
    expect(JSON.stringify(await response.json())).not.toContain('constraint')
    state.rpc.reserve_project_photo = { error: { code: '23514', message: 'Obra arquivada' } }
    response = await upload(jpeg(4000, 3000))
    expect(await response.json()).toEqual({ message: 'Obra arquivada' })
    const full = 'O espaço de arquivos da sua empresa está cheio.'
    state.rpc.reserve_project_photo = { error: { code: 'P0507', message: full } }
    expect(await (await upload(jpeg(4000, 3000))).json()).toEqual({ message: full })
  })
})

describe('registro recusado', () => {
  it('mensagem escrita de propósito chega à pessoa; texto cru do Postgres vira o texto genérico', async () => {
    const local = 'Em serviço oculto, informe o local (pavimento, cômodo, elemento)'
    state.rpc.record_project_photo = { error: { code: '23514', message: local } }
    let response = await upload(jpeg(4000, 3000))
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ message: local })
    state.rpc.record_project_photo = { error: { code: '23514', message: 'new row violates check constraint "attachments_chk"' } }
    response = await upload(jpeg(4000, 3000))
    expect(response.status).toBe(409)
    expect(JSON.stringify(await response.json())).toContain('obra encerrada, serviço inativo ou arquivo incompleto')
  })
})

describe('original da câmera', () => {
  it('aceita JPEG de celular com EXIF/GPS e dados depois do EOI', async () => {
    expect((await upload(jpeg(4000, 3000, exif, [0xff, 0xd8, 0xff, 0xd9, 7, 7]))).status).toBe(200)
  })
  it('aceita panorâmica e 200 MP; recusa pixels ou lado absurdos, arquivo cortado e imagem sem estrutura', async () => {
    expect((await upload(jpeg(16000, 3000))).status).toBe(200)
    expect((await upload(jpeg(16320, 12240))).status).toBe(200)
    expect((await upload(jpeg(32001, 100))).status).toBe(400)
    expect((await upload(jpeg(15000, 15000))).status).toBe(400)
    expect((await upload(jpeg(4000, 3000).subarray(0, 20))).status).toBe(400)
    expect((await upload(new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 0, 0, 0, 0]))).status).toBe(400)
  })
})

describe('leitura do corpo', () => {
  const send = (body: BodyInit, extra: Record<string, string> = {}) => handler(new Request('https://projeto.exemplo.test/functions/v1/project-photo', {
    method: 'POST', body, headers: { ...headers, 'Content-Type': 'multipart/form-data; boundary=x', 'X-Org-Id': id, 'X-Project-Id': id, 'X-Attachment-Id': id, ...extra },
    // @ts-expect-error duplex é exigido pelo Node para corpo em stream
    duplex: 'half',
  }))
  it('conexão interrompida é 502 (o app tenta de novo), não 413', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = new ReadableStream({ pull(controller) { controller.error(new TypeError('conexão caiu')) } })
    expect((await send(broken)).status).toBe(502)
    log.mockRestore()
  })
  it('multipart ilegível (envio cortado) é 502', async () => {
    expect((await send('lixo sem boundary')).status).toBe(502)
  })
  it('só tamanho excedido é 413', async () => {
    const big = new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(22 * 1024 * 1024)); controller.close() },
    })
    expect((await send(big)).status).toBe(413)
  })
})
