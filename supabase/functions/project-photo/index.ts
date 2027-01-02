// Fotos de serviço (módulo 4b; ADR-0003 e ADR-0004). Única porta de escrita das fotos no bucket privado.
// - POST multipart (cabeçalhos X-Org-Id, X-Project-Id, X-Attachment-Id): reserva o envio antes de ler o corpo;
//   recebe display + thumb (+ original de serviço oculto) gerados no aparelho, confere tipo real,
//   ausência de EXIF/XMP nas variantes compartilháveis, dimensões e hash do original; grava e registra.
//   O id da foto vem do aparelho: reenviar a mesma foto confirma sem duplicar.
// - POST JSON { attachmentId, variant }: URL assinada de 5 min, se o banco disser que a pessoa pode abrir.
// - POST ?action=cleanup (service key): remove objetos de reservas não concluídas há mais de 7 dias.
import { createClient } from 'npm:@supabase/supabase-js@2.120.1'
import { isSchedulerCall, publicKey, serverKey } from '../_shared/server-key.ts'
import { readBody } from '../_shared/body.ts'
import { cameraImageSize, detectImage, hasMetadata, imageSize, sha256Hex } from '../_shared/image.ts'
import { errorTag, friendlyMessage } from '../_shared/errors.ts'

// Uma ou mais origens exatas, separadas por vírgula (ex.: app e ambiente de teste local).
const allowedOrigins = (Deno.env.get('PROJECT_PHOTO_ALLOWED_ORIGIN') ?? '').split(',').map((o) => o.trim())
  .filter((o) => URL.canParse(o) && /^https?:\/\//.test(o) && new URL(o).origin === o)
const baseHeaders = {
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type, x-org-id, x-project-id, x-attachment-id',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
}
// Limites por variante: original da câmera até 15 MB; display (até 1920 px) e thumb gerados no aparelho são bem menores.
const maxFile = 15 * 1024 * 1024
const maxDisplay = 6 * 1024 * 1024
const maxThumb = 512 * 1024
// Tetos do original: pixels totais (câmera de 200 MP = ~200 milhões) e lado (panorâmicas são largas e baixas).
// Recusa aqui é definitiva no app e a foto pode ser a única prova do serviço oculto: só barra o absurdo.
const maxOriginalSide = 32000
const maxOriginalPixels = 210_000_000
const maxRequest = maxFile + maxDisplay + maxThumb + 65536
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const hex64 = /^[0-9a-f]{64}$/
const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin')
  return origin && allowedOrigins.includes(origin) ? { ...baseHeaders, 'Access-Control-Allow-Origin': origin } : baseHeaders
}

async function readForm(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) return null
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let length = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > maxRequest) {
      await reader.cancel()
      return null
    }
    chunks.push(new Uint8Array(value))
  }
  return new Response(new Blob(chunks), { headers: request.headers })
}

type Meta = {
  attachmentId: string; nodeId: string; capturedAt: string | null; sha256Original: string
  description: string | null; locationText: string | null; hiddenWork: boolean; visible: boolean
  latitude: number | null; longitude: number | null; accuracy: number | null
}

function parseMeta(raw: unknown): Meta | null {
  if (typeof raw !== 'string' || raw.length > 4000) return null
  let m: Record<string, unknown>
  try { m = JSON.parse(raw) } catch { return null }
  const str = (v: unknown, max: number) => (v == null ? null : typeof v === 'string' && v.length <= max ? v : undefined)
  const num = (v: unknown) => (v == null ? null : typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  const meta = {
    attachmentId: String(m.attachmentId ?? '').toLowerCase(),
    nodeId: String(m.nodeId ?? '').toLowerCase(),
    capturedAt: str(m.capturedAt, 40),
    sha256Original: String(m.sha256Original ?? ''),
    description: str(m.description, 500),
    locationText: str(m.locationText, 200),
    hiddenWork: m.hiddenWork === true,
    visible: m.visible === true,
    latitude: num(m.latitude),
    longitude: num(m.longitude),
    accuracy: num(m.accuracy),
  }
  if (!uuid.test(meta.attachmentId) || !uuid.test(meta.nodeId) || !hex64.test(meta.sha256Original)) return null
  if (Object.values(meta).some((v) => v === undefined)) return null
  if (meta.hiddenWork && !meta.locationText?.trim()) return null
  // ISO 8601 com fuso (o que o aparelho envia): outros formatos que o JS aceita o Postgres recusa.
  if (meta.capturedAt !== null && (!isoTime.test(meta.capturedAt) || Number.isNaN(Date.parse(meta.capturedAt)))) return null
  return meta as Meta
}

Deno.serve(async (request) => {
  const headers = corsHeaders(request)
  const response = (data: object, status = 200) => Response.json(data, { status, headers })
  const fail = (message: string, status: number) => response({ message }, status)
  const originFailure = () => {
    if (!allowedOrigins.length) return fail('Origem do serviço de fotos não configurada', 503)
    const origin = request.headers.get('Origin')
    return origin && !allowedOrigins.includes(origin) ? fail('Origem não autorizada', 403) : null
  }

  if (request.method === 'OPTIONS') return originFailure() ?? new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return fail('Método inválido', 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const serviceKey = serverKey()
  const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]
  const server = createClient(url, serviceKey, { auth: { persistSession: false } })
  const bucket = server.storage.from('org-files')

  if (new URL(request.url).searchParams.get('action') === 'cleanup') {
    if (!isSchedulerCall(request)) {
      return fail('Sem permissão para limpar envios pendentes', 403)
    }
    const { data: expired, error } = await server.rpc('expired_project_photo_uploads')
    if (error) return fail('Falha ao listar envios expirados', 502)
    let cleared = 0
    for (const item of expired) {
      if (!item.has_attachment) {
        const { error } = await bucket.remove(['display', 'thumb', 'original'].map((v) => `${item.object_prefix}/${v}`))
        if (error) continue
      }
      const { error } = await server.rpc('clear_expired_project_photo_upload', { p_id: item.id })
      if (!error) cleared++
    }
    return response({ cleared }, cleared === expired.length ? 200 : 502)
  }

  if (!token) return fail('Entre para enviar fotos', 401)
  const blocked = originFailure()
  if (blocked) return blocked

  const caller = createClient(url, publicKey(), {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  })
  const { data: { user } } = await caller.auth.getUser(token)
  if (!user || user.is_anonymous) return fail('Entre para enviar fotos', 401)

  // Abrir: o banco decide a chave conforme o papel (original só admin/engenheiro; cliente só display publicada).
  if (request.headers.get('Content-Type')?.startsWith('application/json')) {
    const input = await readBody(request).catch(() => null)
    // PERF-03: capas do portal pedidas em paralelo com os dados da obra. As obras vêm das RPCs do portal (só o que
    // o cliente vê) e a chave de cada miniatura vem de photo_object_key como quem chamou: a permissão fica no banco.
    if (input?.covers === true) {
      const projectId = input.projectId
      if (projectId !== undefined && (typeof projectId !== 'string' || !uuid.test(projectId))) return fail('Obra inválida', 400)
      const { data: rows, error } = projectId
        ? await caller.rpc('portal_get_project', { p_project: projectId })
        : await caller.rpc('portal_list_projects')
      if (error) return fail('Obras indisponíveis', 502)
      const ids = [...new Set(((rows ?? []) as { cover_photo_id: string | null }[])
        .map((row) => row.cover_photo_id).filter((id): id is string => !!id && uuid.test(id)))].slice(0, 12)
      const covers = (await Promise.all(ids.map(async (attachmentId) => {
        const { data: key, error: keyError } = await caller.rpc('photo_object_key', { p_attachment: attachmentId, p_variant: 'thumb' })
        if (keyError) console.error('capa sem chave', attachmentId, keyError.code)
        if (!key) return null
        const { data, error } = await bucket.createSignedUrl(key, 300)
        if (error) {
          console.error('capa sem URL assinada', attachmentId, error.message)
          return null
        }
        const signed = new URL(data.signedUrl)
        return { attachmentId, path: signed.pathname + signed.search }
      }))).filter((cover) => cover !== null)
      return response({ covers })
    }
    const variant = input?.variant
    if (typeof input?.attachmentId !== 'string' || !uuid.test(input.attachmentId)
      || !['display', 'thumb', 'original'].includes(variant)) return fail('Foto inválida', 400)
    const { data: key, error: keyError } = await caller.rpc('photo_object_key', { p_attachment: input.attachmentId, p_variant: variant })
    if (keyError) {
      console.error('project-photo: chave da foto', errorTag(keyError))
      return fail('Não foi possível abrir a foto', 502)
    }
    if (!key) return fail('Foto indisponível', 404)
    let download: { download: string } | undefined
    if (input.download === true) {
      // Extensão pelo tipo gravado no objeto (o original pode ser WebP mesmo com display JPEG).
      const slash = key.lastIndexOf('/')
      const { data: listed } = await bucket.list(key.slice(0, slash), { search: key.slice(slash + 1), limit: 1 })
      const ext = listed?.[0]?.metadata?.mimetype === 'image/webp' ? 'webp' : 'jpg'
      download = { download: `foto-${input.attachmentId}-${variant}.${ext}` }
    }
    const { data, error } = await bucket.createSignedUrl(key, 300, download)
    if (error) return fail('Não foi possível abrir a foto', 502)
    const signed = new URL(data.signedUrl)
    return response({ path: signed.pathname + signed.search })
  }

  if (!request.headers.get('Content-Type')?.startsWith('multipart/form-data')) return fail('Envio inválido', 400)
  if (Number(request.headers.get('Content-Length')) > maxRequest) return fail('A foto deve ter até 15 MB', 413)
  const orgId = request.headers.get('X-Org-Id')?.toLowerCase() ?? ''
  const projectId = request.headers.get('X-Project-Id')?.toLowerCase() ?? ''
  const attachmentId = request.headers.get('X-Attachment-Id')?.toLowerCase() ?? ''
  if (!uuid.test(orgId) || !uuid.test(projectId) || !uuid.test(attachmentId)) return fail('Obra inválida', 400)

  // Reserva antes de ler o corpo: permissão, obra aberta e cota (300/h por pessoa, 1.500/h por empresa) valem
  // também para envios que depois forem recusados; e só um pedido por foto sobe arquivos de cada vez.
  // Token da trava deste pedido: só ele a libera se falhar.
  const lease = crypto.randomUUID()
  const { data: reservation, error: reservationError } = await server.rpc('reserve_project_photo', {
    p_actor: user.id, p_org: orgId, p_project: projectId, p_attachment: attachmentId, p_lease: lease,
  })
  if (reservationError) {
    if (reservationError.code === 'P0429') return fail('Limite de envios atingido. Tente mais tarde.', 429)
    if (reservationError.code === '55P03') return fail('Envio desta foto em andamento', 503)
    if (reservationError.code === 'P0507' || reservationError.code === '23514' || reservationError.code === '23505') {
      return fail(friendlyMessage(reservationError, 'Não foi possível enviar esta foto'), 409)
    }
    return fail('Obra indisponível para envio', reservationError.code === '42501' ? 403 : 502)
  }
  if (reservation === 'done') {
    await request.body?.cancel().catch(() => undefined)
    return response({ attachmentId, status: 'done' })
  }
  try {
    const result = await storePhoto(request, { server, bucket, userId: user.id, orgId, projectId, attachmentId })
    if (result.status >= 400) await server.rpc('release_project_photo', { p_actor: user.id, p_attachment: attachmentId, p_lease: lease })
    return response(result.body, result.status)
  } catch (error) {
    console.error('project-photo: falha ao gravar', errorTag(error))
    await server.rpc('release_project_photo', { p_actor: user.id, p_attachment: attachmentId, p_lease: lease })
    return fail('Falha ao enviar a foto', 502)
  }
})

type Store = {
  server: ReturnType<typeof createClient>; bucket: ReturnType<ReturnType<typeof createClient>['storage']['from']>
  userId: string; orgId: string; projectId: string; attachmentId: string
}

async function storePhoto(request: Request, { server, bucket, userId, orgId, projectId, attachmentId }: Store):
  Promise<{ status: number; body: object }> {
  const fail = (message: string, status: number) => ({ status, body: { message } })
  // Só tamanho excedido é recusa definitiva (413). Conexão interrompida é falha passageira (502): o app tenta de novo.
  let body: Response | null
  try {
    body = await readForm(request)
  } catch (error) {
    console.error('project-photo: corpo não lido', errorTag(error))
    return fail('Conexão interrompida durante o envio. Tente de novo.', 502)
  }
  if (!body) return fail('A foto deve ter até 15 MB', 413)
  // O app sempre monta o FormData certo: corpo ilegível é quase sempre envio cortado, então tentar de novo.
  const form = await body.formData().catch(() => null)
  if (!form) return fail('Envio incompleto. Tente de novo.', 502)
  const meta = parseMeta(form.get('meta'))
  if (!meta || meta.attachmentId !== attachmentId) return fail('Dados da foto inválidos', 400)
  const display = form.get('display')
  const thumb = form.get('thumb')
  const original = form.get('original')
  if (!(display instanceof File) || !(thumb instanceof File)) return fail('Arquivos da foto ausentes', 400)
  if (meta.hiddenWork !== (original instanceof File)) return fail('Foto de serviço oculto precisa do arquivo original', 400)

  const displayBytes = new Uint8Array(await display.arrayBuffer())
  const thumbBytes = new Uint8Array(await thumb.arrayBuffer())
  const originalBytes = original instanceof File ? new Uint8Array(await original.arrayBuffer()) : null
  const mime = detectImage(displayBytes)
  const size = imageSize(displayBytes)
  const thumbSize = imageSize(thumbBytes)
  if (!mime || !size || detectImage(thumbBytes) !== mime || !thumbSize) return fail('A foto precisa ser JPEG ou WebP', 400)
  if (Math.min(size.width, size.height, thumbSize.width, thumbSize.height) < 1) return fail('Foto sem dimensões válidas', 400)
  // O que o cliente pode baixar nunca leva EXIF/XMP (GPS) — ADR-0004.
  if (hasMetadata(displayBytes) !== false || hasMetadata(thumbBytes) !== false) {
    return fail('A foto enviada ainda tem metadados de câmera', 400)
  }
  if (Math.max(size.width, size.height) > 1920 || Math.max(thumbSize.width, thumbSize.height) > 480) {
    return fail('Tamanho da foto acima do permitido', 400)
  }
  if (displayBytes.byteLength < 5 || displayBytes.byteLength > maxDisplay || thumbBytes.byteLength < 5
    || thumbBytes.byteLength > maxThumb) {
    return fail('Foto acima do tamanho permitido', 413)
  }
  if (originalBytes) {
    if (originalBytes.byteLength < 5 || originalBytes.byteLength > maxFile) return fail('O original deve ter até 15 MB', 413)
    if (!detectImage(originalBytes)) return fail('O original precisa ser JPEG ou WebP', 400)
    // O original de câmera guarda EXIF/GPS de propósito (ADR-0004): aqui só estrutura e dimensões, nunca metadados.
    const originalSize = cameraImageSize(originalBytes)
    if (!originalSize || Math.min(originalSize.width, originalSize.height) < 1) return fail('O original não é uma imagem válida', 400)
    if (Math.max(originalSize.width, originalSize.height) > maxOriginalSide || originalSize.width * originalSize.height > maxOriginalPixels) return fail('O original tem dimensões acima do permitido', 400)
    if (await sha256Hex(originalBytes) !== meta.sha256Original) {
      return fail('O original recebido diverge do arquivo da câmera', 400)
    }
  }

  const base = `org/${orgId}/project/${projectId}/${meta.attachmentId}`
  const uploads: [string, Uint8Array, string][] = [[`${base}/display`, displayBytes, mime], [`${base}/thumb`, thumbBytes, mime]]
  if (originalBytes) uploads.push([`${base}/original`, originalBytes, detectImage(originalBytes) as string])
  // upsert: um envio interrompido no meio pode ter deixado parte dos objetos; a reserva ainda não virou foto.
  for (const [path, bytes, contentType] of uploads) {
    const { error } = await bucket.upload(path, bytes, { contentType, upsert: true })
    if (error) return fail('Falha ao enviar a foto', 502)
  }

  const { error } = await server.rpc('record_project_photo', {
    p_actor: userId, p_org: orgId, p_project: projectId, p_attachment: meta.attachmentId, p_node: meta.nodeId,
    p_mime: mime, p_size: displayBytes.byteLength, p_width: size.width, p_height: size.height,
    p_sha256_original: meta.sha256Original, p_sha256_stored: await sha256Hex(displayBytes),
    p_captured_at: meta.capturedAt, p_description: meta.description, p_location_text: meta.locationText,
    p_hidden_work: meta.hiddenWork, p_visible: meta.visible, p_has_original: !!originalBytes,
    p_thumb_size: thumbBytes.byteLength, p_original_size: originalBytes?.byteLength ?? null,
    p_latitude: meta.latitude, p_longitude: meta.longitude, p_accuracy: meta.accuracy,
  })
  if (error) {
    const { data: existing } = await server.from('attachments').select('id').eq('id', meta.attachmentId)
      .eq('organization_id', orgId).eq('project_id', projectId).eq('created_by', userId).maybeSingle()
    if (existing) return { status: 200, body: { attachmentId: meta.attachmentId, status: 'done' } }
    if (/^[0-9A-Z]{5}$/.test(error.code)) await bucket.remove(uploads.map(([path]) => path))
    if (error.code === 'P0507') return fail(friendlyMessage(error, 'Espaço de arquivos esgotado'), 409)
    if (error.code === '23503') return fail('Serviço da EAP inexistente nesta obra', 409)
    if (error.code === '23514') return fail(friendlyMessage(error, 'A foto não pôde ser registrada neste serviço (obra encerrada, serviço inativo ou arquivo incompleto)'), 409)
    return fail('Falha ao registrar a foto na obra', error.code === '42501' ? 403 : 502)
  }
  return { status: 200, body: { attachmentId: meta.attachmentId, status: 'recorded' } }
}
