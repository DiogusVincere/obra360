import { createClient } from 'npm:@supabase/supabase-js@2.120.1'
import { isSchedulerCall, publicKey, serverKey } from '../_shared/server-key.ts'
import { readBody } from '../_shared/body.ts'
import { friendlyMessage } from '../_shared/errors.ts'
import { pdfLooksComplete, requestIdOf, sameUpload, uploadRequest } from './checks.ts'

const configuredOrigin = Deno.env.get('PROJECT_PDF_ALLOWED_ORIGIN')?.trim()
const allowedOrigin = configuredOrigin && URL.canParse(configuredOrigin) &&
  /^https?:\/\//.test(configuredOrigin) && new URL(configuredOrigin).origin === configuredOrigin
  ? configuredOrigin
  : null
const headers = {
  ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type, x-org-id, x-project-id',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const maxBytes = 15 * 1024 * 1024
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const categories = new Set([
  'design', 'technical_responsibility', 'legal', 'contract', 'memorial', 'report_test', 'safety', 'manual', 'other',
])
const response = (data: object, status = 200) => Response.json(data, { status, headers })
const fail = (message: string, status: number) => response({ message }, status)

function uploadFailure(error?: { code: string; message: string } | null) {
  if (error?.code === 'P0429') return fail('Limite de envios atingido. Tente mais tarde.', 429)
  if (error?.code === '23514' || error?.code === 'P0507') return fail(friendlyMessage(error, 'Não foi possível enviar o PDF nesta obra'), 409)
  return fail('Obra indisponível para envio', error?.code === '42501' ? 403 : 502)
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
    if (length > maxBytes + 65536) {
      await reader.cancel()
      return null
    }
    chunks.push(new Uint8Array(value))
  }
  return new Response(new Blob(chunks), { headers: request.headers }).formData()
}

// Vale só para chamadas do navegador. A limpeza agendada usa a service key e não envia Origin.
function browserOriginFailure(request: Request) {
  if (!allowedOrigin) return fail('Origem do serviço de PDF não configurada', 503)
  const origin = request.headers.get('Origin')
  if (origin && origin !== allowedOrigin) return fail('Origem não autorizada', 403)
  return null
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return browserOriginFailure(request) ?? new Response(null, { status: 204, headers })
  }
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
    const { data: expired, error } = await server.rpc('expired_project_pdf_uploads')
    if (error) return fail('Falha ao listar envios expirados', 502)
    let cleared = 0
    for (const item of expired) {
      if (!item.has_attachment) {
        const { error } = await bucket.remove([item.object_key])
        if (error) continue
      }
      const { error } = await server.rpc('clear_expired_project_pdf_upload', { p_id: item.id })
      if (!error) cleared++
    }
    return response({ cleared }, cleared === expired.length ? 200 : 502)
  }

  if (!token) return fail('Entre para acessar documentos', 401)
  const originFailure = browserOriginFailure(request)
  if (originFailure) return originFailure

  const caller = createClient(url, publicKey(), {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  })
  const { data: { user } } = await caller.auth.getUser(token)
  if (!user || user.is_anonymous) return fail('Entre para acessar documentos', 401)

  if (request.headers.get('Content-Type')?.startsWith('application/json')) {
    const input = await readBody(request).catch(() => null)
    if (typeof input?.attachmentId !== 'string' || !uuid.test(input.attachmentId)) return fail('Anexo inválido', 400)
    const download = input.download === true
    const { data: allowed } = await caller.rpc('can_download_project_pdf', {
      p_attachment: input.attachmentId, p_staff_only: !download,
    })
    if (!allowed) return fail('Anexo indisponível', 404)
    const { data: attachment } = await server.from('attachments').select('storage_key').eq('id', input.attachmentId).maybeSingle()
    if (!attachment) return fail('Anexo indisponível', 404)
    const key = attachment.storage_key
    if (download) {
      const { data, error } = await bucket.download(key)
      if (error) return fail('Não foi possível abrir o documento', 502)
      return new Response(data, {
        headers: { ...headers, 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="documento.pdf"',
          'Cache-Control': 'private, no-store' },
      })
    }
    const { data, error } = await bucket.createSignedUrl(key, 300, { download: 'documento.pdf' })
    if (error) return fail('Não foi possível abrir o documento', 502)
    const signed = new URL(data.signedUrl)
    return response({ path: signed.pathname + signed.search })
  }

  if (!request.headers.get('Content-Type')?.startsWith('multipart/form-data')) return fail('Envio inválido', 400)
  if (Number(request.headers.get('Content-Length')) > maxBytes + 65536) return fail('O PDF deve ter até 15 MB', 413)
  const orgId = request.headers.get('X-Org-Id')?.toLowerCase() ?? ''
  const projectId = request.headers.get('X-Project-Id')?.toLowerCase() ?? ''
  if (!uuid.test(orgId) || !uuid.test(projectId)) return fail('Obra inválida', 400)
  const { error: scopeError } = await caller.rpc('check_c01_pdf_upload', { p_org: orgId, p_project: projectId })
  if (scopeError) return uploadFailure(scopeError)
  const form = await readForm(request).catch(() => null)
  const file = form?.get('file')
  const documentId = String(form?.get('documentId') ?? '')
  const title = String(form?.get('title') ?? '').trim()
  const category = String(form?.get('category') ?? '')
  const notes = String(form?.get('notes') ?? '').trim()
  const originalHash = String(form?.get('sha256') ?? '')
  if (documentId && !uuid.test(documentId)) return fail('Documento inválido', 400)
  const requestId = requestIdOf(form)
  if (requestId === null) return fail('Pedido inválido', 400)
  if (!(file instanceof File) || file.size < 5 || file.size > maxBytes) return fail('Selecione um PDF de até 15 MB', 400)
  if ((!documentId && (!title || !categories.has(category))) || title.length > 240 || notes.length > 2000) {
    return fail('Confira o título, a categoria e as observações do documento', 400)
  }

  const bytes = await file.arrayBuffer()
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') return fail('O arquivo precisa ser um PDF', 400)
  if (!pdfLooksComplete(bytes)) {
    return fail('O PDF parece incompleto. Baixe o arquivo de novo e envie outra vez.', 400)
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
  if (hash !== originalHash) return fail('O conteúdo recebido diverge do arquivo selecionado', 400)

  // Resposta perdida com o id do pedido: a versão gravada para ele volta, sem comparar conteúdo nem publicação.
  if (requestId) {
    const { data: saved, error: savedError } = await server.rpc('project_pdf_request_version', {
      p_actor: user.id, p_org: orgId, p_project: projectId, p_request: requestId, p_hash: hash,
    })
    if (savedError?.code === '23514') return fail(friendlyMessage(savedError, 'Não foi possível conferir o envio'), 409)
    if (savedError) return fail('Falha ao conferir o envio', 502)
    if (saved) return response({ versionId: saved })
  }
  // Cliente antigo (sem o id): o mesmo arquivo e o mesmo pedido, reenviados há pouco pela mesma pessoa, já estão
  // gravados. Devolve a versão existente em vez de criar outra.
  // Falha nesta consulta não impede o envio: no pior caso, grava uma versão a mais (registrado no log).
  // shortcut: dois pedidos simultâneos (duas abas) passam os dois por aqui; fechar exige chave única no banco.
  const { data: sameFile, error: sameFileError } = requestId ? { data: null, error: null } : await server.from('attachments').select('id')
    .eq('organization_id', orgId).eq('project_id', projectId).eq('created_by', user.id).eq('sha256_original', hash)
    .gte('created_at', new Date(Date.now() - 10 * 60 * 1000).toISOString())
  if (sameFileError) console.error('project-pdf: consulta de reenvio', sameFileError.code)
  if (sameFile?.length) {
    const { data: versions, error: versionsError } = await server.from('document_versions')
      .select('id, document_id, notes, documents!document_versions_document_fk(title, category, visible_to_client, published_version_id, archived_at)')
      .eq('organization_id', orgId).eq('project_id', projectId).in('attachment_id', sameFile.map((a) => a.id))
    if (versionsError) console.error('project-pdf: consulta de reenvio', versionsError.code)
    const kept = sameUpload(versions, uploadRequest(form, { documentId, title, category, notes }))
    if (kept) return response({ versionId: kept.id })
  }

  // Consome a cota apenas depois de validar os campos e os bytes.
  const { data: id, error: reservationError } = await server.rpc('reserve_project_pdf', {
    p_actor: user.id, p_org: orgId, p_project: projectId,
  })
  if (reservationError || !id) return uploadFailure(reservationError)

  const path = `org/${orgId}/project/${projectId}/${id}/display`
  const { error: uploadError } = await bucket.upload(path, bytes, { contentType: 'application/pdf', upsert: false })
  if (uploadError) return fail('Falha ao enviar o PDF', 502)

  const { data: versionId, error } = await server.rpc(requestId ? 'record_project_pdf_request' : 'record_project_pdf', {
    ...(requestId ? { p_request: requestId } : {}),
    p_actor: user.id,
    p_org: orgId,
    p_project: projectId,
    p_attachment: id,
    p_size: file.size,
    p_hash: hash,
    p_document: documentId || null,
    p_title: title || null,
    p_category: documentId ? null : category,
    p_visible: form?.get('visible') === 'true',
    p_notes: notes || null,
    p_require_internal: form?.get('requireInternal') === 'true',
  })
  if (error) {
    const { data: existing, error: lookupError } = await server.from('document_versions')
      .select('id').eq('attachment_id', id).maybeSingle()
    if (existing) return response({ versionId: existing.id })
    if (!lookupError && /^[0-9A-Z]{5}$/.test(error.code)) await bucket.remove([path])
    if (error.code === '23514' || error.code === 'P0507') return fail(friendlyMessage(error, 'Não foi possível registrar o PDF nesta obra'), 409)
    return fail('Falha ao registrar o PDF na obra', error.code === '42501' ? 403 : 502)
  }
  return response({ versionId })
})
