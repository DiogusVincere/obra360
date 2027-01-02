// C-04 · Exportação completa dos dados da empresa. service_role só aqui, no servidor.
// Ações (JSON): request (admin pede), links (admin baixa), continue (a própria função, com a chave de servidor, retoma).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.120.1'
import { isSchedulerCall, publicKey, schedulerHeaders, serverKey } from '../_shared/server-key.ts'
import { readBody } from '../_shared/body.ts'
import { filePath, planFileParts, ZipWriter, type StoredFile } from '../_shared/archive.ts'
import { sha256Hex } from '../_shared/image.ts'
import { dataPart, resumeState, type DataState } from './data.ts'
import { partLimitBytes, partTooLarge, citedForNext, cutInstant, linkTtlSeconds, LINK_TTL_S, planCut, readPlan, uploadSizeFailure, UserFacingError } from './limits.ts'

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
const SCHEMA_VERSION = '20261226000100'
const PAGE_ROWS = 1000
// Tabela grande sai em vários arquivos (tabela-0001.json…), para não montar tudo de uma vez na memória. O banco corta cada
// página no mesmo tamanho: uma linha pode ter mais de 1 MB (árvore de um retrato de progresso).
const CHUNK_BYTES = 4 * 1024 * 1024
// Teto de memória por invocação: uma parte por vez, de dados ou de arquivos (o ZIP fica no buffer até o envio).
const PART_BYTES = 20 * 1024 * 1024
const PART_FILES = 200
const DOWNLOADS_AT_ONCE = 4
// O bucket aceita até 100 MB por objeto, mas o plano gratuito do Storage recusa acima de 50 MB: DATA_EXPORT_MAX_PART_MB baixa
// o limite (padrão 45). Uma parte só passa de PART_BYTES se um único bloco ou arquivo passar; acima do limite, falha com
// mensagem clara.
const MAX_ZIP_BYTES = partLimitBytes(Deno.env.get('DATA_EXPORT_MAX_PART_MB'))
// Passado este tempo desde o início da requisição, a invocação devolve a reserva e chama a próxima.
const BUDGET_MS = 60_000
// E passado este volume: o tempo de CPU por requisição também é limitado (conferir na data), e cresce com os bytes.
// Medido no Node com retratos grandes: ~0,7 s de CPU por parte de dados de 18 MB; assim saem no máximo duas por vez.
const BUDGET_BYTES = 20 * 1024 * 1024
const BUCKET = 'org-exports'
// Link assinado curto (máx. 120 s): quem o recebe pode repassá-lo só dentro dessa janela.

type Part = { n: number; path: string; bytes: number; sha256: string; files: number }

function browserOriginFailure(request: Request) {
  if (!allowedOrigin) return fail('A exportação ainda não foi configurada neste ambiente. Avise o administrador da conta ou o suporte.', 503)
  const origin = request.headers.get('Origin')
  if (origin && origin !== allowedOrigin) return fail('Origem não autorizada', 403)
  return null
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

function checkSize(size: number) {
  if (size > MAX_ZIP_BYTES) throw partTooLarge(MAX_ZIP_BYTES)
}

// Partes de dados: uma tabela por vez, JSON + CSV, em ZIPs de até 20 MB. A última leva o manifest.json da exportação.
async function nextDataPart(server: SupabaseClient, exportId: string, lease: string, org: string, state: DataState,
  cut: ReturnType<typeof planCut>, fileParts: number, startedAt: number) {
  const built = await dataPart({
    state, cut, partBytes: PART_BYTES, chunkBytes: CHUNK_BYTES, sha256: sha256Hex,
    tables: await rpc<string[]>(server, 'data_export_tables', {}),
    // Paginação por chave: a próxima página começa depois da última linha lida, então linhas gravadas pela equipe no meio
    // da exportação não deslocam as páginas (com OFFSET, uma inserção antes da posição omitia uma linha e repetia outra).
    page: async (table, after, maxBytes) => {
      const page: Record<string, unknown>[] = await rpc(server, 'data_export_page', {
        p_export: exportId, p_lease: lease, p_table: table, p_offset: 0, p_limit: PAGE_ROWS, p_after: after, p_max_bytes: maxBytes,
      })
      // Toda linha precisa ser da empresa: falha a exportação inteira se o filtro deixar passar outra.
      const key = table === 'organizations' ? 'id' : 'organization_id'
      if (table !== 'profiles' && page.some((row) => row[key] !== org)) throw new Error(`Linha de outra empresa em ${table}`)
      return page
    },
    manifest: ({ n, tables, late, ...cited }) => ({
      formato: 'exportacao-dados-empresa',
      // 2: os dados podem ocupar várias partes; este arquivo fica na última delas e diz em qual parte está cada tabela.
      versao_formato: 2,
      versao_schema: SCHEMA_VERSION,
      organizacao_id: org,
      exportacao_id: exportId,
      gerado_em: new Date().toISOString(),
      datas: 'ISO 8601 em UTC',
      csv: 'UTF-8 com BOM, separador ";". Texto que começaria com fórmula recebe apóstrofo no CSV (o JSON guarda o original).',
      partes: n + fileParts,
      lista_de_partes: Array.from({ length: n + fileParts }, (_, i) => ({ parte: i + 1, conteudo: i < n ? 'dados' : 'arquivos guardados' })),
      arquivos_guardados: 'Nas partes de arquivos: arquivos/<obra>/<anexo>/<variante>, com manifest-parte-NN.json próprio. PDFs de relatórios emitidos: variante "report". PDFs de RDO emitidos: variante "rdo".',
      // Fotos sincronizadas e relatórios finalizados depois do início ficam de fora (registro e arquivo) e entram na próxima exportação.
      anexos_depois_do_inicio: late.attachments,
      relatorios_depois_do_inicio: late.report_snapshots,
      // Registrados antes do início, mas sem o arquivo no armazenamento: o registro fica, o arquivo falta.
      anexos_sem_arquivo: cut.missingFiles,
      relatorios_sem_pdf: cut.missingPdf,
      rdos_sem_pdf: cut.missingRdo,
      // Linhas gravadas depois do início que citam anexos cortados: o registro fica, o anexo entra na próxima exportação.
      anexos_citados_para_a_proxima: citedForNext(cited),
      inicio_do_corte: new Date(startedAt).toISOString(),
      corte: 'O início do corte vale para anexos, relatórios emitidos e PDFs de RDO. As demais tabelas são lidas durante a exportação e podem incluir registros gravados depois dele.',
      tabelas: tables,
    }),
  })
  checkSize(built.zip.length)
  return built
}

async function filesPart(server: SupabaseClient, exportId: string, lease: string, files: StoredFile[], n: number) {
  const bucket = server.storage.from('org-files')
  const zip = new ZipWriter()
  const listed: object[] = []
  for (let i = 0; i < files.length; i += DOWNLOADS_AT_ONCE) {
    const batch = files.slice(i, i + DOWNLOADS_AT_ONCE)
    const downloaded = await Promise.all(batch.map(async (file) => {
      const { data, error } = await bucket.download(file.object_key)
      if (error || !data) throw new Error('Arquivo guardado indisponível')
      return new Uint8Array(await data.arrayBuffer())
    }))
    for (const [index, bytes] of downloaded.entries()) {
      const file = batch[index]!
      const path = filePath(file)
      zip.add(path, bytes)
      listed.push({ caminho: path, origem: file.object_key, variante: file.variant, bytes: bytes.length,
        sha256: await sha256Hex(bytes) })
    }
    checkSize(zip.size)
    // Download longo não pode deixar a reserva vencer no meio da parte.
    await rpc(server, 'renew_data_export', { p_export: exportId, p_lease: lease })
  }
  const name = `manifest-parte-${String(n).padStart(2, '0')}.json`
  zip.add(name, encoder.encode(JSON.stringify({ parte: n, gerado_em: new Date().toISOString(), arquivos: listed }, null, 2)))
  return { zip: zip.finish(), files: files.length + 1 }
}

// Chama a próxima invocação. Só conta como entregue com resposta 202; senão, tenta de novo e depois desiste.
async function handOff(url: string, exportId: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const reply = await fetch(`${url}/functions/v1/data-export`, {
      method: 'POST',
      headers: { ...schedulerHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'continue', exportId }),
    }).catch(() => null)
    await reply?.body?.cancel()
    if (reply?.status === 202) return true
    await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)))
  }
  return false
}

async function run(server: SupabaseClient, url: string, exportId: string, startedAt: number) {
  const lease = crypto.randomUUID()
  const org = await rpc<string | null>(server, 'claim_data_export', { p_export: exportId, p_lease: lease })
  if (!org) return
  const failExport = (message = 'Não foi possível gerar a exportação. Solicite novamente.') => server.rpc('fail_data_export', {
    p_export: exportId, p_lease: lease, p_message: message,
  })
  try {
    const { data: row, error } = await server.from('data_exports').select('parts, started_at').eq('id', exportId).single()
    if (error) throw new Error('Exportação não encontrada')
    const done = new Set((row.parts as Part[]).map((part) => part.n))
    // A lista é cortada no início do processamento (started_at), então o plano é o mesmo em toda continuação.
    // Plano fixado na primeira chamada (qualquer reserva lê o mesmo), lido em páginas até o fim.
    // shortcut: cada invocação relê o plano inteiro (1 página por 1000 itens); com centenas de milhares de anexos, ler só
    // as linhas da parte em curso.
    const startedAtMs = cutInstant(row.started_at)
    const plan = await readPlan((after) => rpc<(StoredFile & { object_key: string | null; total: number })[]>(server,
      'data_export_files', { p_export: exportId, p_lease: lease, p_after_id: after?.id ?? null, p_after_variant: after?.variant ?? null }))
    const cut = planCut(plan)
    const fileParts = planFileParts(cut.packed as StoredFile[], PART_BYTES, PART_FILES)
    let written = 0
    // Devolve a vez à próxima invocação quando esta já gravou algo e passou do tempo ou do volume.
    const handedOff = async () => {
      if (!written || (written < BUDGET_BYTES && Date.now() - startedAt <= BUDGET_MS)) return false
      await rpc(server, 'release_data_export', { p_export: exportId, p_lease: lease })
      if (await handOff(url, exportId)) return true
      // A próxima invocação não respondeu: retoma a reserva (se ninguém a pegou) e marca a falha.
      const again = await rpc<string | null>(server, 'claim_data_export', { p_export: exportId, p_lease: lease })
      if (again) await failExport()
      return true
    }
    const store = async (n: number, built: { zip: Uint8Array<ArrayBuffer>; files: number }, state: DataState | null) => {
      // A reserva entra no nome: invocação antiga (reserva vencida) nunca sobrescreve a parte de outra.
      const path = `${org}/${exportId}/parte-${String(n).padStart(2, '0')}-${lease}.zip`
      const sha256 = await sha256Hex(built.zip)
      await rpc(server, 'renew_data_export', { p_export: exportId, p_lease: lease })
      const { error: uploadError } = await server.storage.from(BUCKET)
        .upload(path, built.zip, { contentType: 'application/zip', upsert: true })
      if (uploadError) throw uploadSizeFailure(uploadError) ?? new Error('Falha ao gravar a parte da exportação')
      const part: Part = { n, path, bytes: built.zip.length, sha256, files: built.files }
      await rpc(server, 'record_data_export_part', { p_export: exportId, p_lease: lease, p_part: part, p_state: state })
      written += built.zip.length
    }
    // Os dados vêm primeiro: só depois deles se sabe o número das partes de arquivos.
    let state = resumeState(await rpc<DataState | null>(server, 'data_export_state', { p_export: exportId, p_lease: lease }), done.size)
    while (!state.done) {
      if (await handedOff()) return
      const built = await nextDataPart(server, exportId, lease, org, state, cut, fileParts.length, startedAtMs)
      await store(built.state.n, built, built.state)
      state = built.state
    }
    for (const [index, files] of fileParts.entries()) {
      const n = state.n + 1 + index
      if (done.has(n)) continue
      if (await handedOff()) return
      await store(n, await filesPart(server, exportId, lease, files, n), null)
    }
    await rpc(server, 'finish_data_export', { p_export: exportId, p_lease: lease })
    // A exportação anterior venceu agora: apaga os ZIPs dela já, sem esperar a limpeza agendada (que cobre uma falha aqui).
    await cleanup(server).catch(() => console.error('data-export', exportId, 'limpeza da exportação anterior adiada'))
  } catch (error) {
    console.error('data-export', exportId, error instanceof Error ? error.message : 'falha')
    await (error instanceof UserFacingError ? failExport(error.message) : failExport())
  }
}

// Remove os ZIPs de exportações vencidas, substituídas ou com falha (ação cleanup e fim de cada exportação).
async function cleanup(server: SupabaseClient) {
  const stale = await rpc<{ id: string; organization_id: string }[]>(server, 'data_exports_to_clean', { p_limit: 20 })
  const bucket = server.storage.from(BUCKET)
  let cleared = 0
  for (const item of stale) {
    const prefix = `${item.organization_id}/${item.id}`
    let emptied = false
    for (let round = 0; round < 20; round++) {
      const { data: objects, error } = await bucket.list(prefix, { limit: 1000 })
      if (error) break
      if (!objects.length) {
        emptied = true
        break
      }
      const { error: removeError } = await bucket.remove(objects.map((object) => `${prefix}/${object.name}`))
      if (removeError) break
    }
    if (!emptied) continue
    const { error } = await server.rpc('mark_data_export_cleaned', { p_export: item.id })
    if (!error) cleared++
  }
  return { cleared, pending: stale.length - cleared }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return browserOriginFailure(request) ?? new Response(null, { status: 204, headers })
  }
  if (request.method !== 'POST') return fail('Método inválido', 405)
  const startedAt = Date.now()

  const url = Deno.env.get('SUPABASE_URL')!
  const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]
  const server = createClient(url, serverKey(), { auth: { persistSession: false } })
  const input = await readBody(request).catch(() => null)
  const exportId = typeof input?.exportId === 'string' ? input.exportId.toLowerCase() : ''

  if (input?.action === 'continue') {
    if (!isSchedulerCall(request)) return fail('Sem permissão', 403)
    if (!uuid.test(exportId)) return fail('Exportação inválida', 400)
    background(run(server, url, exportId, startedAt))
    return response({ accepted: true }, 202)
  }

  // Limpeza agendada (cron externo, com a service key): ZIPs vencidos e processamentos abandonados.
  if (input?.action === 'cleanup') {
    if (!isSchedulerCall(request)) return fail('Sem permissão', 403)
    const result = await cleanup(server).catch(() => null)
    return result ? response(result, result.pending ? 502 : 200) : fail('Falha na limpeza', 502)
  }

  if (!token) return fail('Entre para exportar os dados', 401)
  const originFailure = browserOriginFailure(request)
  if (originFailure) return originFailure
  const caller = createClient(url, publicKey(), {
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
      if (error?.code === 'P0507') return fail(error.message, 409)
      // Mensagem fixa: 42501 também pode vir de falha interna de permissão e vazaria nome de objeto do banco.
      if (error?.code === '42501') {
        console.error('data-export: solicitação negada', { code: error.code })
        return fail('Somente administradores da empresa podem exportar os dados', 403)
      }
      return fail('Não foi possível solicitar a exportação', 403)
    }
    // A limpeza não roda aqui: não pode consumir o tempo nem travar a exportação nova.
    background(run(server, url, id, startedAt))
    return response({ exportId: id }, 202)
  }

  if (input?.action === 'links') {
    if (!uuid.test(exportId)) return fail('Exportação inválida', 400)
    // RLS: só o admin da empresa lê a linha.
    const { data: row } = await caller.from('data_exports')
      .select('id, organization_id, status, expires_at, parts').eq('id', exportId).maybeSingle()
    if (!row) return fail('Exportação indisponível', 404)
    const remaining = Math.floor((Date.parse(row.expires_at ?? '') - Date.now()) / 1000)
    if (row.status !== 'ready' || !(remaining > 0)) return fail('Exportação vencida ou ainda em preparo', 409)
    // Sem trilha gravada (quem gerou), não há link.
    const { error: trailError } = await server.rpc('record_data_export_links', { p_export: row.id, p_actor: user.id })
    if (trailError) {
      if (trailError.code === 'P0429') return fail('Limite de gerações de link por hora atingido. Tente mais tarde.', 429)
      return fail('Exportação vencida ou indisponível', trailError.code === '42501' ? 403 : 502)
    }
    const partPath = new RegExp(`^${row.organization_id}/${row.id}/parte-[0-9]{2,}-[0-9a-f-]{36}\\.zip$`)
    const links = []
    for (const part of (row.parts as Part[]).toSorted((a, b) => a.n - b.n)) {
      if (!partPath.test(part.path)) return fail('Exportação inválida', 409)
      // Link curto: o arquivo fica 24 h, mas cada link vale 2 min e a tela gera outro quando precisar.
      const { data, error } = await server.storage.from(BUCKET)
        .createSignedUrl(part.path, linkTtlSeconds(remaining), { download: part.path.split('/').pop() })
      if (error) return fail('Não foi possível gerar o link', 502)
      const signed = new URL(data.signedUrl)
      links.push({ n: part.n, bytes: part.bytes, sha256: part.sha256, path: signed.pathname + signed.search })
    }
    return response({ expiresAt: row.expires_at, linkTtlSeconds: LINK_TTL_S, links })
  }

  return fail('Ação inválida', 400)
})
