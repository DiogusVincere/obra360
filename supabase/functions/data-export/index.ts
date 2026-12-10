// C-04 · Exportação completa dos dados da empresa. service_role só aqui, no servidor.
// Ações (JSON): request (admin pede), links (admin baixa), continue (a própria função, com a service key, retoma).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { timingSafeEqual } from 'node:crypto'
import { filePath, planFileParts, toCsv, ZipWriter, type StoredFile } from '../_shared/archive.ts'
import { sha256Hex } from '../_shared/image.ts'

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined

const configuredOrigin = Deno.env.get('DATA_EXPORT_ALLOWED_ORIGIN')?.trim()
const allowedOrigin = configuredOrigin && URL.canParse(configuredOrigin) &&
  /^https?:\/\//.test(configuredOrigin) && new URL(configuredOrigin).origin === configuredOrigin
  ? configuredOrigin
  : null
const headers = {
  ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const response = (data: object, status = 200) => Response.json(data, { status, headers })
const fail = (message: string, status: number) => response({ message }, status)
const encoder = new TextEncoder()

// Versão do schema gravada no manifest: a última migração que mexe na exportação.
const SCHEMA_VERSION = '20261217000100'
const PAGE_ROWS = 1000
// Teto de memória por invocação: uma parte de arquivos por vez (o ZIP fica no buffer até o envio).
const PART_BYTES = 40 * 1024 * 1024
const PART_FILES = 500
// Passado este tempo, a invocação devolve a reserva e chama a próxima (limite de tempo da Edge Function).
const BUDGET_MS = 90_000
const BUCKET = 'org-exports'

type Part = { n: number; path: string; bytes: number; sha256: string; files: number }

function browserOriginFailure(request: Request) {
  if (!allowedOrigin) return fail('Origem do serviço de exportação não configurada', 503)
  const origin = request.headers.get('Origin')
  if (origin && origin !== allowedOrigin) return fail('Origem não autorizada', 403)
  return null
}

function sameSecret(a: string, b: string) {
  const left = encoder.encode(a)
  const right = encoder.encode(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

function background(task: Promise<unknown>) {
  const guarded = task.catch((error) => console.error('data-export', error instanceof Error ? error.message : 'falha'))
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(guarded)
}

async function rpc<T>(server: SupabaseClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await server.rpc(name, args)
  // Só o código vai para o log: a mensagem do Postgres pode citar valores de colunas.
  if (error) throw new Error(`${name}: ${error.code ?? 'erro'}`)
  return data as T
}

async function json(value: unknown) {
  const bytes = encoder.encode(JSON.stringify(value, null, 2))
  return { bytes, sha256: await sha256Hex(bytes) }
}

// Parte 1: uma tabela por vez, JSON + CSV, e o manifest.json com contagens e hashes.
async function dataPart(server: SupabaseClient, exportId: string, lease: string, org: string, totalParts: number) {
  const zip = new ZipWriter()
  const tables: object[] = []
  for (const table of await rpc<string[]>(server, 'data_export_tables', {})) {
    const rows: Record<string, unknown>[] = []
    for (let offset = 0; ; offset += PAGE_ROWS) {
      const page = await rpc<Record<string, unknown>[]>(server, 'data_export_page', {
        p_export: exportId, p_lease: lease, p_table: table, p_offset: offset, p_limit: PAGE_ROWS,
      })
      rows.push(...page)
      if (page.length < PAGE_ROWS) break
    }
    // Toda linha precisa ser da empresa: falha a exportação inteira se o filtro deixar passar outra.
    if (table !== 'organizations' && table !== 'profiles' && rows.some((row) => row.organization_id !== org)) {
      throw new Error(`Linha de outra empresa em ${table}`)
    }
    const files = []
    for (const [extension, bytes] of [['json', encoder.encode(JSON.stringify(rows, null, 2))],
      ['csv', encoder.encode(toCsv(rows))]] as const) {
      zip.add(`${table}.${extension}`, bytes)
      files.push({ caminho: `${table}.${extension}`, bytes: bytes.length, sha256: await sha256Hex(bytes) })
    }
    tables.push({ tabela: table, linhas: rows.length, arquivos: files })
  }
  const manifest = await json({
    formato: 'exportacao-dados-empresa',
    versao_formato: 1,
    versao_schema: SCHEMA_VERSION,
    organizacao_id: org,
    exportacao_id: exportId,
    gerado_em: new Date().toISOString(),
    datas: 'ISO 8601 em UTC',
    csv: 'UTF-8 com BOM, separador ";". Texto iniciado por = + - @ recebe apóstrofo no CSV (o JSON guarda o original).',
    partes: totalParts,
    arquivos_guardados: 'Partes 2 em diante: arquivos/<obra>/<anexo>/<variante>, com manifest-parte-NN.json próprio.',
    tabelas: tables,
  })
  zip.add('manifest.json', manifest.bytes)
  return { zip: zip.finish(), files: tables.length * 2 + 1 }
}

async function filesPart(server: SupabaseClient, files: StoredFile[], n: number) {
  const bucket = server.storage.from('org-files')
  const zip = new ZipWriter()
  const listed: object[] = []
  for (const file of files) {
    const { data, error } = await bucket.download(file.object_key)
    if (error || !data) throw new Error(`Arquivo indisponível: ${file.object_key}`)
    const bytes = new Uint8Array(await data.arrayBuffer())
    const path = filePath(file)
    zip.add(path, bytes)
    listed.push({ caminho: path, origem: file.object_key, variante: file.variant, bytes: bytes.length,
      sha256: await sha256Hex(bytes) })
  }
  const name = `manifest-parte-${String(n).padStart(2, '0')}.json`
  zip.add(name, (await json({ parte: n, gerado_em: new Date().toISOString(), arquivos: listed })).bytes)
  return { zip: zip.finish(), files: files.length + 1 }
}

async function run(server: SupabaseClient, url: string, serviceKey: string, exportId: string) {
  const startedAt = Date.now()
  const lease = crypto.randomUUID()
  const org = await rpc<string | null>(server, 'claim_data_export', { p_export: exportId, p_lease: lease })
  if (!org) return
  try {
    const { data: row, error } = await server.from('data_exports').select('parts').eq('id', exportId).single()
    if (error) throw new Error('Exportação não encontrada')
    const done = new Set((row.parts as Part[]).map((part) => part.n))
    const files = await rpc<StoredFile[]>(server, 'data_export_files', { p_export: exportId, p_lease: lease })
    const fileParts = planFileParts(files, PART_BYTES, PART_FILES)
    const total = 1 + fileParts.length
    for (let n = 1; n <= total; n++) {
      if (done.has(n)) continue
      if (done.size && Date.now() - startedAt > BUDGET_MS) {
        await rpc(server, 'release_data_export', { p_export: exportId, p_lease: lease })
        await fetch(`${url}/functions/v1/data-export`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'continue', exportId }),
        })
        return
      }
      const built = n === 1
        ? await dataPart(server, exportId, lease, org, total)
        : await filesPart(server, fileParts[n - 2]!, n)
      const path = `${org}/${exportId}/parte-${String(n).padStart(2, '0')}.zip`
      const sha256 = await sha256Hex(built.zip)
      const { error: uploadError } = await server.storage.from(BUCKET)
        .upload(path, built.zip, { contentType: 'application/zip', upsert: true })
      if (uploadError) throw new Error('Falha ao gravar a parte da exportação')
      const part: Part = { n, path, bytes: built.zip.length, sha256, files: built.files }
      await rpc(server, 'record_data_export_part', { p_export: exportId, p_lease: lease, p_part: part })
      done.add(n)
    }
    await rpc(server, 'finish_data_export', { p_export: exportId, p_lease: lease })
  } catch (error) {
    console.error('data-export', exportId, error instanceof Error ? error.message : 'falha')
    await server.rpc('fail_data_export', {
      p_export: exportId, p_lease: lease, p_message: 'Não foi possível gerar a exportação. Solicite novamente.',
    })
  }
}

// Remove os ZIPs de exportações vencidas ou com falha (sem pg_cron: roda a cada pedido).
async function cleanup(server: SupabaseClient) {
  const stale = await rpc<{ id: string; organization_id: string }[]>(server, 'data_exports_to_clean', { p_limit: 20 })
  const bucket = server.storage.from(BUCKET)
  for (const item of stale) {
    const prefix = `${item.organization_id}/${item.id}`
    const { data: objects, error } = await bucket.list(prefix, { limit: 1000 })
    if (error) continue
    if (objects.length) {
      const { error: removeError } = await bucket.remove(objects.map((object) => `${prefix}/${object.name}`))
      if (removeError) continue
    }
    await server.rpc('mark_data_export_cleaned', { p_export: item.id })
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return browserOriginFailure(request) ?? new Response(null, { status: 204, headers })
  }
  if (request.method !== 'POST') return fail('Método inválido', 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return fail('Entre para exportar os dados', 401)
  const server = createClient(url, serviceKey, { auth: { persistSession: false } })
  const input = await request.json().catch(() => null)
  const exportId = typeof input?.exportId === 'string' ? input.exportId.toLowerCase() : ''

  if (input?.action === 'continue') {
    if (!sameSecret(token, serviceKey)) return fail('Sem permissão', 403)
    if (!uuid.test(exportId)) return fail('Exportação inválida', 400)
    background(run(server, url, serviceKey, exportId))
    return response({ accepted: true }, 202)
  }

  const originFailure = browserOriginFailure(request)
  if (originFailure) return originFailure
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  })
  const { data: { user } } = await caller.auth.getUser(token)
  if (!user || user.is_anonymous) return fail('Entre para exportar os dados', 401)

  if (input?.action === 'request') {
    const orgId = typeof input.orgId === 'string' ? input.orgId.toLowerCase() : ''
    if (!uuid.test(orgId)) return fail('Empresa inválida', 400)
    const { data: id, error } = await caller.rpc('request_data_export', { p_org: orgId })
    if (error || !id) {
      if (error?.code === 'P0429') return fail(error.message, 429)
      return fail(error?.code === '42501' ? error.message : 'Não foi possível solicitar a exportação', 403)
    }
    // Falha na limpeza não pode travar a exportação nova.
    background(cleanup(server).catch(() => undefined).then(() => run(server, url, serviceKey, id)))
    return response({ exportId: id }, 202)
  }

  if (input?.action === 'links') {
    if (!uuid.test(exportId)) return fail('Exportação inválida', 400)
    // RLS: só o admin da empresa lê a linha.
    const { data: row } = await caller.from('data_exports')
      .select('id, organization_id, status, expires_at, parts').eq('id', exportId).maybeSingle()
    if (!row) return fail('Exportação indisponível', 404)
    const remaining = Math.floor((Date.parse(row.expires_at ?? '') - Date.now()) / 1000)
    background(cleanup(server))
    if (row.status !== 'ready' || !(remaining > 0)) return fail('Exportação vencida ou ainda em preparo', 409)
    const { error: trailError } = await server.rpc('record_data_export_links', { p_export: row.id, p_actor: user.id })
    if (trailError) return fail('Não foi possível gerar o link', 502)
    const links = []
    for (const part of (row.parts as Part[]).toSorted((a, b) => a.n - b.n)) {
      if (!part.path.startsWith(`${row.organization_id}/${row.id}/`)) return fail('Exportação inválida', 409)
      const { data, error } = await server.storage.from(BUCKET)
        .createSignedUrl(part.path, Math.min(remaining, 86_400), { download: part.path.split('/').pop() })
      if (error) return fail('Não foi possível gerar o link', 502)
      const signed = new URL(data.signedUrl)
      links.push({ n: part.n, bytes: part.bytes, sha256: part.sha256, path: signed.pathname + signed.search })
    }
    return response({ expiresAt: row.expires_at, links })
  }

  return fail('Ação inválida', 400)
})
