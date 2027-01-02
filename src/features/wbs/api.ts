// Acesso a dados da EAP (módulo 3). Progresso, status e peso só por RPC: o banco grava os históricos.
import { NO_ABORT } from '@/shared/lib/abort'
import { readAllPages } from '@/shared/lib/pages'
import { supabase } from '@/services/supabase'
import type { Database } from '@/shared/types/database'

type Tables = Database['public']['Tables']
export type WbsRow = Tables['wbs_nodes']['Row']
export type WbsInsert = Tables['wbs_nodes']['Insert']
export type WbsUpdate = Tables['wbs_nodes']['Update']
export type SnapshotRow = Tables['progress_snapshots']['Row']
export type OpStatus = Database['public']['Enums']['service_op_status']
export type ProgressSource = Database['public']['Enums']['progress_source']

export type LiveProgress = {
  project: { physical: number | null; validated: number | null; weightsDefaulted: boolean }
  byNode: Map<string, { physical: number | null; validated: number | null; weightsDefaulted: boolean }>
}

const num = (v: number | string | null) => (v === null ? null : Number(v))

export async function listWbs(orgId: string, projectId: string, signal: AbortSignal = NO_ABORT): Promise<WbsRow[]> {
  // Lida com o cache do aparelho como plano B: sem rede, falha na hora em vez das novas tentativas automáticas
  // do postgrest-js em GET (ADR-0003, OFFLINE-02). A EAP aceita 5000 nós: lê por páginas (ordem sem empate, com id).
  return readAllPages((from, to) => supabase.from('wbs_nodes').select('*')
    .eq('organization_id', orgId).eq('project_id', projectId).order('position').order('created_at').order('id')
    .range(from, to).retry(false).abortSignal(signal), signal)
}

/**
 * Serviços (ids) que já têm ao menos uma foto concluída marcada como "visível ao cliente".
 * Leitura direta com RLS (equipe interna); sem SQL novo.
 */
export async function listNodesWithClientPhoto(orgId: string, projectId: string): Promise<Set<string>> {
  const rows = await readAllPages((from, to) => supabase.from('attachment_links')
    .select('target_id, attachments!inner(kind, upload_status, visible_to_client)')
    .eq('organization_id', orgId).eq('project_id', projectId).eq('target_type', 'wbs_node')
    .eq('attachments.kind', 'photo').eq('attachments.upload_status', 'complete')
    .eq('attachments.visible_to_client', true).order('id').range(from, to))
  return new Set(rows.map((row) => row.target_id))
}

export async function getProgress(orgId: string, projectId: string, signal: AbortSignal = NO_ABORT): Promise<LiveProgress> {
  // O total da obra (node_id nulo) vem na última linha: sem ler todas as páginas ele se perde.
  const data = await readAllPages((from, to) => supabase.rpc('get_project_progress', { p_org: orgId, p_project: projectId })
    .order('node_id', { ascending: true }).range(from, to).abortSignal(signal), signal)
  const result: LiveProgress = { project: { physical: null, validated: null, weightsDefaulted: false }, byNode: new Map() }
  // O total da obra vem com node_id nulo e o progresso é nulo quando nada conta; o tipo gerado não diz isso.
  const rows = data as Array<{ node_id: string | null; physical: number | string | null;
    validated: number | string | null; weights_defaulted: boolean | null }>
  for (const row of rows) {
    const value = { physical: num(row.physical), validated: num(row.validated), weightsDefaulted: !!row.weights_defaulted }
    if (row.node_id === null) result.project = value
    else result.byNode.set(row.node_id, value)
  }
  return result
}

export async function createNode(input: WbsInsert): Promise<WbsRow> {
  const { data, error } = await supabase.from('wbs_nodes').insert(input).select('*').single()
  if (error) throw error
  return data
}

export async function updateNode(orgId: string, id: string, patch: WbsUpdate): Promise<void> {
  const { error } = await supabase.from('wbs_nodes').update(patch)
    .eq('organization_id', orgId).eq('id', id).select('id').single()
  if (error) throw error
}

export async function setWeight(nodeId: string, weight: number, reason: string): Promise<void> {
  const { error } = await supabase.rpc('set_wbs_weight', { p_node: nodeId, p_weight: weight, p_reason: reason })
  if (error) throw error
}

export async function setPlannedQuantity(nodeId: string, planned: number, reason: string): Promise<void> {
  const { error } = await supabase.rpc('set_planned_quantity', { p_node: nodeId, p_planned: planned, p_reason: reason })
  if (error) throw error
}

export async function setRequiresInspection(nodeId: string, required: boolean, reason: string): Promise<void> {
  const { error } = await supabase.rpc('set_requires_inspection', { p_node: nodeId, p_required: required, p_reason: reason })
  if (error) throw error
}

export type ProgressUpdate = {
  nodeId: string
  percent?: number | null
  executedQty?: number | null
  justification?: string | null
  source?: ProgressSource
  clientCreatedAt?: string | null
  clientEntryId?: string | null
}

export async function updateProgress(u: ProgressUpdate, signal?: AbortSignal): Promise<string> {
  const request = supabase.rpc('update_service_progress', {
    p_node: u.nodeId,
    p_percent: u.percent ?? undefined,
    p_executed_qty: u.executedQty ?? undefined,
    p_justification: u.justification ?? undefined,
    p_source: u.source ?? 'field',
    p_client_created_at: u.clientCreatedAt ?? undefined,
    p_client_entry_id: u.clientEntryId ?? undefined,
  })
  const { data, error, status } = await (signal ? request.abortSignal(signal) : request)
  if (error) throw withStatus(error, status)
  return data
}

export async function changeStatus(nodeId: string, to: OpStatus, reason?: string, clientOpId?: string,
  signal?: AbortSignal): Promise<void> {
  const request = supabase.rpc('change_service_status', {
    p_node: nodeId, p_to: to, p_reason: reason || undefined, p_client_op_id: clientOpId,
  })
  const { error, status } = await (signal ? request.abortSignal(signal) : request)
  if (error) throw withStatus(error, status)
}

// Envios da fila: o status HTTP separa falha passageira (502, 503, 429) de recusa do banco (classifyFailure).
function withStatus<T extends object>(error: T, status: number): T & { status: number } {
  return Object.assign(error, { status })
}

export async function convertToGroup(nodeId: string): Promise<void> {
  const { error } = await supabase.rpc('convert_wbs_service_to_group', { p_node: nodeId })
  if (error) throw error
}

export async function duplicateSubtree(nodeId: string): Promise<string> {
  const { data, error } = await supabase.rpc('duplicate_wbs_subtree', { p_node: nodeId })
  if (error) throw error
  return data
}

export async function listProgressEntries(orgId: string, nodeId: string) {
  const { data, error } = await supabase.from('progress_entries')
    .select('id, created_at, percent_before, percent_after, executed_qty_before, executed_qty_after, justification, source')
    .eq('organization_id', orgId).eq('wbs_node_id', nodeId).order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export async function listSnapshots(orgId: string, projectId: string) {
  const { data, error } = await supabase.from('progress_snapshots')
    .select('id, taken_at, kind, physical_percent, validated_percent, weights_defaulted, published, published_at')
    .eq('organization_id', orgId).eq('project_id', projectId).order('taken_at', { ascending: false }).limit(20)
  if (error) throw error
  return data
}

export async function takeSnapshot(projectId: string): Promise<string> {
  const { data, error } = await supabase.rpc('take_progress_snapshot', { p_project: projectId })
  if (error) throw error
  return data
}

export async function publishSnapshot(snapshotId: string): Promise<void> {
  const { error } = await supabase.rpc('publish_progress_snapshot', { p_snapshot: snapshotId })
  if (error) throw error
}

// Templates de EAP (US-09/11). Aplicar e salvar só por RPC; nós de template são imutáveis.
export type TemplateRow = Tables['wbs_templates']['Row']

export async function listTemplates(orgId: string): Promise<TemplateRow[]> {
  const { data, error } = await supabase.from('wbs_templates').select('*')
    .eq('organization_id', orgId).is('archived_at', null).order('is_demo', { ascending: false }).order('name')
  if (error) throw error
  return data
}

export async function applyTemplate(projectId: string, templateId: string, parentId: string | null): Promise<number> {
  const { data, error } = await supabase.rpc('apply_wbs_template', {
    p_project: projectId, p_template: templateId, ...(parentId ? { p_parent: parentId } : {}),
  })
  if (error) throw error
  return data
}

export async function saveAsTemplate(projectId: string, name: string, description: string): Promise<string> {
  const { data, error } = await supabase.rpc('save_wbs_as_template', {
    p_project: projectId, p_name: name, ...(description.trim() ? { p_description: description } : {}),
  })
  if (error) throw error
  return data
}

export async function archiveTemplate(orgId: string, templateId: string): Promise<void> {
  // .single(): nenhuma linha alterada (sem permissão ou já arquivado) vira erro, não sucesso silencioso.
  const { error } = await supabase.from('wbs_templates').update({ archived_at: new Date().toISOString() })
    .eq('organization_id', orgId).eq('id', templateId).is('archived_at', null).select('id').single()
  if (error) throw error
}
