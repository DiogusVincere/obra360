import { createClient } from 'npm:@supabase/supabase-js@2.120.1'
import { publicKey, serverKey } from '../_shared/server-key.ts'
import { friendlyMessage } from '../_shared/errors.ts'
import { CloudflarePdfRenderer, isPdf, MAX_PDF_BYTES, PdfLimitError, rendererBase, trackRenderer } from '../_shared/pdf-renderer.ts'
import type { RdoPdfSource } from './template-v1.ts'
import { DEFAULT_APP_NAME, RdoPdfTooLargeError, renderRdoPdf } from './template-v2.ts'

const configuredOrigin = Deno.env.get('PROJECT_PDF_ALLOWED_ORIGIN')?.trim()
const allowedOrigin = configuredOrigin && /^https?:\/\//.test(configuredOrigin) && URL.canParse(configuredOrigin)
  && new URL(configuredOrigin).origin === configuredOrigin ? configuredOrigin : null
const headers = {
  ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Cache-Control': 'private, no-store',
  Vary: 'Origin',
}
// Validade do link assinado; src/features/daily-reports/pdf.ts guarda o mesmo valor em ms (RDO_PDF_LINK_TTL_MS).
const LINK_TTL_SECONDS = 300
const appName = Deno.env.get('APP_NAME')?.trim() || DEFAULT_APP_NAME
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isoDate = /^\d{4}-\d{2}-\d{2}$/
const response = (data: object, status = 200) => Response.json(data, { headers, status })
const fail = (message: string, status: number) => response({ message }, status)
type Reservation = { id: string; createdAt: string; source: RdoPdfSource | null; canRender: boolean; leaseToken: string | null; pdfSha256: string | null }

function databaseFailure(error: { code: string; message: string }) {
  if (error.code === '42501') return fail('Exportação indisponível para este usuário', 403)
  if (error.code === '23514') return fail(friendlyMessage(error, 'Exportação fora das regras do RDO'), 409)
  if (error.code === 'P0507') return fail(friendlyMessage(error, 'Espaço de arquivos esgotado'), 409)
  if (error.code === 'P0429') return fail(friendlyMessage(error, 'Limite de exportações atingido. Tente mais tarde.'), 429)
  if (error.code === '22008' || error.code === '22007') return fail('Período inválido', 400)
  return fail('Não foi possível preparar a exportação', 502)
}

async function readInput(request: Request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json') || !request.body) return null
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return JSON.parse(text + decoder.decode())
    size += value.length
    if (size > 1024) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
}

Deno.serve(async (request) => {
  if (!allowedOrigin) return fail('A geração de PDF ainda não foi configurada neste ambiente. Avise o administrador da conta ou o suporte.', 503)
  const origin = request.headers.get('Origin')
  if (origin && origin !== allowedOrigin) return fail('Origem não autorizada', 403)
  if (request.method === 'OPTIONS') return new Response(null, { headers, status: 204 })
  if (request.method !== 'POST') return fail('Método inválido', 405)

  const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return fail('Entre para exportar o RDO', 401)
  const url = Deno.env.get('SUPABASE_URL')!
  const caller = createClient(url, publicKey(), { auth: { persistSession: false } })
  const { data: { user }, error: authError } = await caller.auth.getUser(token)
  if (authError || !user || user.is_anonymous) return fail('Entre para exportar o RDO', 401)

  const input = await readInput(request).catch(() => null)
  if (!input || ![input.orgId, input.projectId].every((id) => typeof id === 'string' && uuid.test(id))
    || ![input.from, input.to].every((date) => typeof date === 'string' && isoDate.test(date))) {
    return fail('Informe a obra e o período do RDO', 400)
  }

  const server = createClient(url, serverKey(), { auth: { persistSession: false } })
  const access = { p_actor: user.id, p_org: input.orgId.toLowerCase(), p_project: input.projectId.toLowerCase() }
  const { data, error } = await server.rpc('prepare_rdo_pdf', { ...access, p_from: input.from, p_to: input.to })
  if (error) return databaseFailure(error)
  const reservation = data as Reservation
  const prefix = `org/${access.p_org}/project/${access.p_project}/rdo/${reservation.id}`
  const key = `${prefix}/display`
  const bucket = server.storage.from('org-files')

  // Falha depois da reserva devolve a vez a uma nova tentativa, sem esperar os dois minutos.
  // Se a liberação também falhar, a reserva expira sozinha.
  // unused: o navegador da Cloudflare não chegou a ser usado, e a tentativa volta para a cota diária.
  const release = async (failure: Response, unused = false) => {
    if (reservation.canRender && reservation.leaseToken) {
      await server.rpc('release_rdo_pdf', { ...access, p_export: reservation.id, p_lease: reservation.leaseToken, p_unused: unused })
        .then(() => undefined, () => undefined)
    }
    return failure
  }

  let sha256 = reservation.pdfSha256
  if (!sha256) {
    // Sem a reserva vigente ninguém sela o hash: outro pedido está gerando ou finalizando este PDF.
    if (!reservation.canRender || !reservation.leaseToken) return fail('Este PDF está sendo preparado. Tente novamente em instantes.', 503)
    const { data: stored, error: listError } = await bucket.list(prefix, { search: 'display' })
    if (listError) return release(fail('Arquivo indisponível no armazenamento', 502), true)
    if (!stored.some((object) => object.name === 'display')) {
      let renderer: ReturnType<typeof trackRenderer> | null = null
      try {
        if (reservation.source?.version !== 1) return release(fail('Versão do RDO indisponível para exportação', 409), true)
        const account = Deno.env.get('CLOUDFLARE_ACCOUNT_ID') ?? ''
        const apiToken = Deno.env.get('CLOUDFLARE_API_TOKEN') ?? ''
        // Sem segredos não adianta tentar de novo: avisa que falta configuração.
        if (!/^[a-z0-9]+$/i.test(account) || !apiToken) return release(fail('A geração de PDF ainda não foi configurada neste ambiente. Avise o administrador da conta ou o suporte.', 503), true)
        renderer = trackRenderer(new CloudflarePdfRenderer(account, apiToken, rendererBase((name) => Deno.env.get(name))))
        const bytes = await renderRdoPdf(renderer, reservation.source, reservation.id, reservation.createdAt, { appName })
        const { error: uploadError } = await bucket.upload(key, bytes, { contentType: 'application/pdf', upsert: false })
        // Conflito de gravação é tratado abaixo: prevalecem os bytes já armazenados.
        if (uploadError && !/exist|duplicate/i.test(uploadError.message)) throw uploadError
      } catch (error) {
        const unused = !renderer || renderer.unused(error)
        if (error instanceof RdoPdfTooLargeError) return release(fail(error.message, 409), unused)
        if (error instanceof PdfLimitError) return release(fail(error.message, 429), unused)
        return release(fail('Não foi possível gerar o PDF. Tente novamente.', 502), unused)
      }
    }
    // Se outro pedido gravou primeiro, ou se a confirmação se perdeu, prevalecem os bytes já armazenados.
    const { data: file, error: downloadError } = await bucket.download(key)
    if (downloadError || !file) return release(fail('Não foi possível guardar o PDF. Tente novamente.', 502))
    const bytes = file.size > MAX_PDF_BYTES ? new Uint8Array(0) : new Uint8Array(await file.arrayBuffer())
    if (!isPdf(bytes)) {
      // Objeto inválido e ainda sem vínculo: remove para a próxima tentativa regenerar (o banco só permite antes da finalização).
      await bucket.remove([key]).then(() => undefined, () => undefined)
      return release(fail('O PDF armazenado está inválido', 502))
    }
    const size = bytes.length
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
    const { error: finalizeError } = await server.rpc('finalize_rdo_pdf', { ...access, p_export: reservation.id, p_size: size, p_sha256: sha256, p_lease: reservation.leaseToken })
    if (finalizeError) {
      // Recusa definitiva (regra, limite, espaço cheio): o PDF não será vinculado, então não fica órfão no bucket.
      if (['23514', 'P0429', 'P0507'].includes(finalizeError.code)) await bucket.remove([key]).then(() => undefined, () => undefined)
      return release(databaseFailure(finalizeError))
    }
  }
  // PDF já vinculado (pdfSha256 na reserva) só ganha um novo link: o vínculo e o ledger não são refeitos.
  const { data: signed, error: signingError } = await bucket.createSignedUrl(key, LINK_TTL_SECONDS, { download: `rdo-${input.from}-${input.to}.pdf` })
  if (signingError || !signed) return fail('Não foi possível abrir o PDF', 502)
  const signedUrl = new URL(signed.signedUrl)
  return response({ id: reservation.id, sha256, path: signedUrl.pathname + signedUrl.search })
})
