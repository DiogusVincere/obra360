import { createClient } from 'npm:@supabase/supabase-js@2.120.1'
import { publicKey, serverKey } from '../_shared/server-key.ts'
import { readBody } from '../_shared/body.ts'
import { errorTag, friendlyMessage } from '../_shared/errors.ts'
import { CloudflarePdfRenderer, MAX_PDF_BYTES, PdfLimitError, rendererBase, trackRenderer } from '../_shared/pdf-renderer.ts'
import { discardRefused, lowerIds, sourceForAudience } from './refusal.ts'
import { ReportTooLargeError, sha256, storeReportPdf, type ReportSource, type ReportStorageProvider } from './template-v1.ts'

const configuredOrigin = Deno.env.get('PROJECT_PDF_ALLOWED_ORIGIN')?.trim()
const origin = configuredOrigin && URL.canParse(configuredOrigin) && /^https?:\/\//.test(configuredOrigin)
  && new URL(configuredOrigin).origin === configuredOrigin ? configuredOrigin : null
const headers = {
  ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  Vary: 'Origin',
}
const reply = (data: object, status = 200) => Response.json(data, { headers, status })
const fail = (message: string, status: number) => reply({ message }, status)
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const date = /^\d{4}-\d{2}-\d{2}$/
const kind = /^(progress_weekly|progress_monthly|photo)$/
type Reservation = { id: string; createdAt: string; leaseToken: string | null; source: ReportSource | null; pdfSha256: string | null }
type Bucket = ReturnType<ReturnType<typeof createClient>['storage']['from']>

function storageProvider(bucket: Bucket, key: string): ReportStorageProvider {
  return {
    async image(asset, maxBytes) {
      if (maxBytes <= 0) throw new ReportTooLargeError()
      const { data, error } = await bucket.createSignedUrl(asset.key, 90)
      if (error || !data || !['image/jpeg', 'image/webp', 'image/png'].includes(asset.mime)) {
        throw new Error('Imagem indisponível')
      }
      const response = await fetch(data.signedUrl, { redirect: 'error', signal: AbortSignal.timeout(10000) })
      const etag = (value: string | null) => value?.replace(/^"|"$/g, '')
      if (!response.ok || !response.body || response.headers.get('content-type') !== asset.mime
        || (asset.etag && etag(response.headers.get('etag')) !== etag(asset.etag))) {
        await response.body?.cancel()
        throw new Error('Imagem indisponível ou divergente do snapshot')
      }
      // O limite é aplicado durante a leitura, inclusive sem Content-Length.
      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let size = 0
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.length
        if (size > maxBytes) {
          await reader.cancel()
          throw new ReportTooLargeError()
        }
        chunks.push(value)
      }
      const bytes = new Uint8Array(size)
      let offset = 0
      for (const chunk of chunks) {
        bytes.set(chunk, offset)
        offset += chunk.length
      }
      if (asset.hash && await sha256(bytes) !== asset.hash) throw new Error('Imagem divergente do snapshot')
      let binary = ''
      for (let start = 0; start < bytes.length; start += 8192) {
        binary += String.fromCharCode(...bytes.subarray(start, start + 8192))
      }
      return `data:${asset.mime};base64,${btoa(binary)}`
    },
    async readPdf() {
      const prefix = key.slice(0, key.lastIndexOf('/'))
      const { data: objects, error: listError } = await bucket.list(prefix, { search: 'display' })
      if (listError) throw listError
      if (!objects.some((object) => object.name === 'display')) return null
      const { data, error } = await bucket.download(key)
      if (error || !data || data.size > MAX_PDF_BYTES) throw new Error('PDF indisponível')
      return new Uint8Array(await data.arrayBuffer())
    },
    async writePdf(bytes) {
      const { error } = await bucket.upload(key, bytes, { contentType: 'application/pdf', upsert: false })
      if (error && !/exist|duplicate/i.test(error.message)) throw error
    },
  }
}

Deno.serve(async (request) => {
  if (!origin) return fail('Origem do serviço de PDF não configurada', 503)
  const requestOrigin = request.headers.get('Origin')
  if (requestOrigin && requestOrigin !== origin) return fail('Origem não autorizada', 403)
  if (request.method === 'OPTIONS') return new Response(null, { headers, status: 204 })
  if (request.method !== 'POST') return fail('Método inválido', 405)
  const input = lowerIds(await readBody(request).catch(() => null))
  if (!input || typeof input !== 'object') return fail('Pedido inválido', 400)

  const url = Deno.env.get('SUPABASE_URL')!
  const server = createClient(url, serverKey(), { auth: { persistSession: false } })
  const bucket = server.storage.from('org-files')
  const sign = async (key: string, seconds: number) => {
    const { data, error } = await bucket.createSignedUrl(key, seconds)
    if (error || !data) return fail('Não foi possível abrir o PDF', 502)
    const signed = new URL(data.signedUrl)
    return reply({ path: signed.pathname + signed.search })
  }

  if (input.action === 'shared') {
    if (typeof input.token !== 'string' || !/^[a-f0-9]{64}$/.test(input.token)) return fail('Link indisponível', 404)
    const { data, error } = await server.rpc('resolve_report_link', { p_token: input.token })
    if (error) return fail('Não foi possível abrir o PDF', 502)
    if (data?.rateLimited) return fail('Muitos acessos. Tente novamente em instantes.', 429)
    const secondsLeft = data ? Math.floor((Date.parse(data.expiresAt) - Date.now()) / 1000) : 0
    if (!data || secondsLeft < 1) return fail('Link indisponível', 404)
    // shortcut: resolve_report_link e a assinatura da URL são chamadas separadas; uma revogação entre as duas deixa a URL valer até 30 s. Aceito: janela curta e PDF já final. Fechar só se a revogação virar exigência imediata (assinar dentro da transação não é possível via Storage API).
    return sign(data.key, Math.min(secondsLeft, 30))
  }

  if (!['generate', 'open'].includes(input.action) || typeof input.reportId !== 'string' || !uuid.test(input.reportId)) {
    return fail('Pedido inválido', 400)
  }
  const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return fail('Entre para acessar o relatório', 401)
  const caller = createClient(url, publicKey(), { auth: { persistSession: false } })
  const { data: { user }, error: authError } = await caller.auth.getUser(token)
  if (authError || !user || user.is_anonymous) return fail('Entre para acessar o relatório', 401)

  if (input.action === 'open') {
    const { data, error } = await server.rpc('get_report_pdf', { p_actor: user.id, p_report: input.reportId })
    if (error || !data) return fail('Relatório indisponível', error?.code === '42501' ? 403 : 502)
    return sign(data, 60)
  }

  if (![input.orgId, input.projectId].every((id) => typeof id === 'string' && uuid.test(id))
    || ![input.from, input.to].every((day) => typeof day === 'string' && date.test(day))
    || typeof input.kind !== 'string' || !kind.test(input.kind) || typeof input.publish !== 'boolean') {
    return fail('Informe a obra, tipo e período do relatório', 400)
  }
  const args = { p_actor: user.id, p_org: input.orgId, p_project: input.projectId, p_report: input.reportId }
  const { data, error } = await server.rpc('prepare_report_pdf', {
    ...args, p_kind: input.kind, p_from: input.from, p_to: input.to, p_publish: input.publish,
  })
  if (error || !data) {
    if (error?.code === '42501') return fail('Relatório indisponível', 403)
    // Só as regras conhecidas voltam com texto; o resto não expõe mensagem do banco.
    if (error?.code === '23514') {
      return fail(friendlyMessage(error, 'Relatório fora das regras de geração'), 409)
    }
    // Cota por hora e espaço cheio (20270107000300): mensagem escrita para a pessoa.
    if (error?.code === 'P0429') return fail(friendlyMessage(error, 'Limite de relatórios atingido. Tente mais tarde.'), 429)
    if (error?.code === 'P0507') return fail(friendlyMessage(error, 'Espaço de arquivos esgotado'), 409)
    if (error?.code === '22008' || error?.code === '22007') return fail('Período inválido', 400)
    return fail('Não foi possível preparar o relatório', 502)
  }
  const reservation = data as Reservation
  if (reservation.pdfSha256) return reply({ id: reservation.id, sha256: reservation.pdfSha256 })
  if (!reservation.leaseToken || !reservation.source) return fail('O relatório está sendo preparado. Tente novamente.', 503)

  const lease = { ...args, p_lease: reservation.leaseToken }
  const key = `org/${input.orgId}/project/${input.projectId}/reports/${reservation.id}/display`
  let renderer: ReturnType<typeof trackRenderer> | null = null
  try {
    renderer = trackRenderer(new CloudflarePdfRenderer(Deno.env.get('CLOUDFLARE_ACCOUNT_ID') ?? '', Deno.env.get('CLOUDFLARE_API_TOKEN') ?? '',
      rendererBase((name) => Deno.env.get(name))))
    const stored = await storeReportPdf(renderer, sourceForAudience(reservation.source, input.publish === true), reservation.id, reservation.createdAt, storageProvider(bucket, key))
    const result = await server.rpc('finalize_report_pdf', { ...lease, p_size: stored.size, p_sha256: stored.hash })
    if (result.error) throw result.error
    return reply({ id: reservation.id, sha256: result.data })
  } catch (error) {
    // Apaga o PDF recusado antes de soltar a reserva. Outras falhas mantêm o PDF: a repetição com o mesmo id o reaproveita.
    const refusal = await discardRefused(error, () => bucket.remove([key]))
    // Navegador da Cloudflare não usado: a tentativa volta para a cota diária.
    await server.rpc('release_report_pdf', { ...lease, p_unused: !renderer || renderer.unused(error) }).then(() => undefined, () => undefined)
    if (error instanceof ReportTooLargeError) return fail(error.message, 409)
    if (error instanceof PdfLimitError) return fail(error.message, 429)
    if (refusal.message) return fail(refusal.message, 409)
    console.error('report-pdf: falha ao gerar', errorTag(error))
    return fail('Não foi possível gerar o relatório. Tente novamente.', 502)
  }
})
