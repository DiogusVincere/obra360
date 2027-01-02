// Acesso a dados da qualidade (módulo 7a): modelos de FVS, FVS e NC. Escrita só por RPC.
import { supabase } from '@/services/supabase'
import { readAllPages } from '@/shared/lib/pages'
import type { Database, Json } from '@/shared/types/database'
import type {
  AnswerDraft, EvidenceLink, FrozenInspectionPayload, InspectionStatus, NcOrigin, NcSeverity, NcStatus, QualityStatus,
} from './rules'
import { activeChainServices, answersPayload, parseInspectionPayload } from './rules'

type Tables = Database['public']['Tables']
export type TemplateRow = Tables['inspection_templates']['Row']
export type VersionRow = Tables['inspection_template_versions']['Row']
export type ItemRow = Tables['inspection_template_items']['Row']
// Sem o payload congelado (Json recursivo): a tela não o usa e ele pesa na lista.
export type InspectionRow = Omit<Tables['inspections']['Row'], 'payload'>
export type AnswerRow = Tables['inspection_answers']['Row']
export type NcRow = Tables['nonconformities']['Row']
export type ServiceRow = Pick<Tables['wbs_nodes']['Row'], 'id' | 'name' | 'op_status' | 'quality_status' | 'requires_inspection'
  | 'is_hidden_work'>

export type TemplateWithVersions = TemplateRow & { versions: (VersionRow & { items: ItemRow[] })[] }

/** Versão publicada mais recente e rascunho em aberto, se houver. */
export function versionsOf(t: TemplateWithVersions) {
  const published = t.versions.filter((v) => v.published_at).sort((a, b) => b.version - a.version)
  return { published: published[0] ?? null, draft: t.versions.find((v) => !v.published_at) ?? null }
}

/**
 * Papel de quem está na tela, só para mostrar botões; o banco confere de novo em cada RPC. Equipe de campo é o
 * colaborador com permissão de atualizar serviços nesta obra.
 */
export async function qualityAccess(orgId: string, projectId?: string) {
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError) throw userError
  if (!user) return { userId: null, manager: false, field: false, canValidate: false }
  const { data, error } = await supabase.from('organization_members').select('role, can_validate')
    .eq('organization_id', orgId).eq('profile_id', user.id).eq('status', 'active').maybeSingle()
  if (error) throw error
  const manager = data?.role === 'admin' || data?.role === 'engineer'
  let field = false
  if (data?.role === 'collaborator' && projectId) {
    const link = await supabase.from('project_members').select('can_update_services').eq('organization_id', orgId)
      .eq('project_id', projectId).eq('profile_id', user.id).is('archived_at', null).maybeSingle()
    if (link.error) throw link.error
    field = !!link.data?.can_update_services
  }
  return {
    userId: user.id, manager, field,
    canValidate: manager && !!data?.can_validate,
  }
}

export async function listTemplates(orgId: string): Promise<TemplateWithVersions[]> {
  const { data, error } = await supabase.from('inspection_templates')
    .select('*, versions:inspection_template_versions!inspection_template_versions_organization_id_template_id_fkey(*, items:inspection_template_items(*))')
    .eq('organization_id', orgId).order('name')
  if (error) throw error
  return (data as unknown as TemplateWithVersions[]).map((t) => ({
    ...t, versions: t.versions.map((v) => ({ ...v, items: [...v.items].sort((a, b) => a.position - b.position) })),
  }))
}

export async function createTemplate(orgId: string, name: string, category: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_inspection_template', { p_org: orgId, p_name: name, p_category: category || undefined })
  if (error) throw error
  return data
}

/** base: updated_at do rascunho carregado, ou '-infinity' se não havia; o banco recusa salvar sobre edição de outra pessoa. */
export async function saveTemplateDraft(templateId: string, items: { text: string; required: boolean; requires_photo: boolean }[],
  base: string): Promise<void> {
  const { error } = await supabase.rpc('save_inspection_template_draft', { p_template: templateId, p_items: items as Json, p_base: base })
  if (error) throw error
}

export async function publishTemplate(templateId: string): Promise<number> {
  const { data, error } = await supabase.rpc('publish_inspection_template', { p_template: templateId })
  if (error) throw error
  return data
}

export async function archiveTemplate(templateId: string): Promise<void> {
  const { error } = await supabase.rpc('archive_inspection_template', { p_template: templateId })
  if (error) throw error
}

export async function listServices(orgId: string, projectId: string): Promise<ServiceRow[]> {
  const data = await readAllPages((from, to) => supabase.from('wbs_nodes')
    .select('id, parent_id, kind, active, name, op_status, quality_status, requires_inspection, is_hidden_work')
    .eq('organization_id', orgId).eq('project_id', projectId)
    .order('position').order('created_at').order('id').range(from, to))
  return activeChainServices(data).map(({ id, name, op_status, quality_status, requires_inspection, is_hidden_work }) => ({
    id, name, op_status, quality_status, requires_inspection, is_hidden_work,
  }))
}

export async function listInspections(orgId: string, projectId: string): Promise<(InspectionRow & { answers: AnswerRow[] })[]> {
  const data = await readAllPages((from, to) => supabase.from('inspections').select('id, organization_id, project_id, wbs_node_id, '
    + 'template_version_id, attempt, status, notes, reason, result_at, result_by, content_hash, chain_hash, '
    + 'previous_inspection_id, created_at, created_by, updated_at, answers:inspection_answers(*)')
    .eq('organization_id', orgId).eq('project_id', projectId).order('created_at', { ascending: false }).order('id')
    .range(from, to))
  return data as unknown as (InspectionRow & { answers: AnswerRow[] })[]
}

export type InspectionDetail = InspectionRow & {
  payload: FrozenInspectionPayload | null
  resultByName: string | null
}

/** Lê uma FVS específica do histórico com o payload congelado e o nome de quem registrou o resultado. */
export async function getInspectionDetail(orgId: string, inspectionId: string): Promise<InspectionDetail | null> {
  const { data, error } = await supabase.from('inspections').select('*')
    .eq('organization_id', orgId).eq('id', inspectionId).maybeSingle()
  if (error) throw error
  if (!data) return null
  let resultByName: string | null = null
  if (data.result_by) {
    const member = await supabase.from('organization_members').select('profiles(full_name)')
      .eq('organization_id', orgId).eq('profile_id', data.result_by).maybeSingle()
    if (member.error) throw member.error
    resultByName = member.data?.profiles?.full_name || null
  }
  const { payload, ...row } = data
  return { ...row, payload: parseInspectionPayload(payload), resultByName }
}

export async function startInspection(nodeId: string, templateId: string): Promise<string> {
  const { data, error } = await supabase.rpc('start_inspection', { p_node: nodeId, p_template: templateId })
  if (error) throw error
  return data
}

export async function saveAnswers(inspectionId: string, answers: Record<string, AnswerDraft>, notes: string): Promise<void> {
  const { error } = await supabase.rpc('save_inspection_answers', {
    // Texto vazio limpa as observações; null manteria as anteriores.
    p_inspection: inspectionId, p_answers: answersPayload(answers) as Json, p_notes: notes.trim(),
  })
  if (error) throw error
}

export async function concludeInspection(inspectionId: string, result: Extract<InspectionStatus, 'approved' | 'rejected'>,
  reason: string, severity: NcSeverity): Promise<string> {
  const { data, error } = await supabase.rpc('conclude_inspection', {
    p_inspection: inspectionId, p_result: result, p_reason: reason.trim() || undefined, p_severity: severity,
  })
  if (error) throw error
  return data
}

/** Situação atual da FVS: usada para reconhecer uma conclusão que gravou mas cuja resposta se perdeu. */
export async function inspectionStatus(inspectionId: string): Promise<InspectionStatus | null> {
  const { data, error } = await supabase.from('inspections').select('status').eq('id', inspectionId).maybeSingle()
  if (error) throw error
  return data?.status ?? null
}

export async function discardInspection(inspectionId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('discard_inspection', { p_inspection: inspectionId, p_reason: reason.trim() })
  if (error) throw error
}

export async function changeQualityStatus(nodeId: string, to: QualityStatus, reason: string): Promise<void> {
  const { error } = await supabase.rpc('change_quality_status', { p_node: nodeId, p_to: to, p_reason: reason.trim() || undefined })
  if (error) throw error
}

export async function listNonconformities(orgId: string, projectId: string): Promise<NcRow[]> {
  return readAllPages((from, to) => supabase.from('nonconformities').select('*')
    .eq('organization_id', orgId).eq('project_id', projectId).order('created_at', { ascending: false }).order('id')
    .range(from, to))
}

/** Quem pode ser responsável pela NC: gestores da empresa e colaboradores vinculados à obra (o banco confere). */
export async function listResponsibles(orgId: string, projectId: string): Promise<{ id: string; name: string }[]> {
  const [members, links] = await Promise.all([
    supabase.from('organization_members').select('profile_id, role, profiles(full_name)')
      .eq('organization_id', orgId).eq('status', 'active').in('role', ['admin', 'engineer', 'collaborator']),
    supabase.from('project_members').select('profile_id').eq('organization_id', orgId).eq('project_id', projectId)
      .is('archived_at', null),
  ])
  if (members.error) throw members.error
  if (links.error) throw links.error
  const linked = new Set(links.data.map((l) => l.profile_id))
  return members.data.filter((m) => m.role !== 'collaborator' || linked.has(m.profile_id))
    .map((m) => ({ id: m.profile_id, name: m.profiles?.full_name || 'Sem nome' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

export type NcInput = {
  title: string; description: string; severity: NcSeverity; origin: Exclude<NcOrigin, 'fvs'>; nodeId: string
  responsibleId: string; dueOn: string; visibleToClient: boolean
}

/** id gerado no aparelho por formulário: reenviar o mesmo pedido devolve a mesma NC. */
export async function createNonconformity(projectId: string, f: NcInput, id: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_nonconformity', {
    p_project: projectId, p_node: f.nodeId || (null as unknown as string), p_title: f.title.trim(),
    p_description: f.description.trim() || undefined, p_severity: f.severity, p_origin: f.origin,
    p_responsible: f.responsibleId || undefined, p_due_on: f.dueOn || undefined, p_visible_to_client: f.visibleToClient,
    p_id: id,
  })
  if (error) throw error
  return data
}

export type NcPatch = Partial<Pick<NcRow, 'title' | 'description' | 'severity' | 'probable_cause' | 'corrective_action'
  | 'responsible_id' | 'due_on' | 'visible_to_client'>>
const NC_FIELDS: Record<keyof NcPatch, string> = {
  title: 'o título', description: 'a descrição', severity: 'a gravidade', probable_cause: 'a causa provável',
  corrective_action: 'a ação corretiva', responsible_id: 'o responsável', due_on: 'o prazo',
  visible_to_client: 'a visibilidade ao cliente',
}
const comparable = (v: unknown) => (typeof v === 'string' ? v.trim() || null : v ?? null)

/** Outra pessoa gravou o mesmo campo enquanto esta editava. `theirs`: o que está gravado agora nesses campos. */
export class NcConflict extends Error {
  theirs: NcPatch
  constructor(message: string, theirs: NcPatch) {
    super(message)
    this.theirs = theirs
  }
}

/**
 * Grava só o que esta pessoa mudou em relação ao que ela abriu (`opened`), sobre a NC relida: a RPC recebe todos os
 * campos, e a cópia da tela desfaria o que outra pessoa gravou.
 */
export async function updateNonconformity(opened: NcRow, patch: NcPatch): Promise<void> {
  // shortcut: entre esta leitura e a gravação ainda cabe a gravação de outra pessoa; fechar a janela pede versão na RPC.
  const { data: fresh, error: readError } = await supabase.from('nonconformities').select('*').eq('id', opened.id).single()
  if (readError) throw readError
  const mine = (Object.keys(patch) as (keyof NcPatch)[]).filter((k) => comparable(patch[k]) !== comparable(opened[k]))
  if (!mine.length) return
  const clash = mine.filter((k) => comparable(fresh[k]) !== comparable(opened[k]) && comparable(fresh[k]) !== comparable(patch[k]))
  if (clash.length) {
    const theirs = Object.fromEntries(clash.map((k) => [k, fresh[k]])) as NcPatch
    const shown = clash.map((k) => (['title', 'description', 'probable_cause', 'corrective_action'].includes(k)
      ? `${NC_FIELDS[k]} ("${fresh[k] ?? 'vazio'}")` : NC_FIELDS[k])).join(', ')
    throw new NcConflict(`Outra pessoa mudou ${shown} desta NC enquanto você editava. O seu texto continua aqui: salvar de `
      + 'novo grava o seu por cima; cancelar mantém o que ela gravou.', theirs)
  }
  const v = { ...fresh, ...Object.fromEntries(mine.map((k) => [k, patch[k]])) } as NcRow
  const { error } = await supabase.rpc('update_nonconformity', {
    p_nc: opened.id,
    p_title: v.title.trim(),
    p_description: (v.description?.trim() || null) as unknown as string,
    p_severity: v.severity,
    p_probable_cause: (v.probable_cause?.trim() || null) as unknown as string,
    p_corrective_action: (v.corrective_action?.trim() || null) as unknown as string,
    p_responsible: (v.responsible_id || null) as unknown as string,
    p_due_on: (v.due_on || null) as unknown as string,
    p_visible_to_client: v.visible_to_client,
  })
  if (error) throw error
}

export async function changeNcStatus(ncId: string, to: NcStatus, reason: string): Promise<void> {
  const { error } = await supabase.rpc('change_nonconformity_status', { p_nc: ncId, p_to: to, p_reason: reason.trim() || undefined })
  if (error) throw error
}

// ---------------------------------------------------------------- Fotos como evidência (módulo 7b)
export async function listInspectionPhotos(inspectionId: string): Promise<EvidenceLink[]> {
  const { data, error } = await supabase.from('inspection_photos').select('item_id, attachment_id')
    .eq('inspection_id', inspectionId).order('created_at')
  if (error) throw error
  return data
}

/** itemId nulo: foto geral da FVS. */
export async function addInspectionPhoto(inspectionId: string, itemId: string | null, attachmentId: string): Promise<void> {
  // O tipo gerado não marca p_item como anulável; o banco aceita nulo (foto geral).
  const { error } = await supabase.rpc('add_inspection_photo', {
    p_inspection: inspectionId, p_item: itemId as string, p_attachment: attachmentId,
  })
  if (error) throw error
}

export async function removeInspectionPhoto(inspectionId: string, itemId: string | null, attachmentId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_inspection_photo', {
    p_inspection: inspectionId, p_item: itemId as string, p_attachment: attachmentId,
  })
  if (error) throw error
}

export async function listNcPhotos(orgId: string, projectId: string) {
  return readAllPages((from, to) => supabase.from('nonconformity_photos').select('nonconformity_id, attachment_id')
    .eq('organization_id', orgId).eq('project_id', projectId).order('created_at').order('attachment_id').order('nonconformity_id')
    .range(from, to))
}

export async function addNcPhoto(ncId: string, attachmentId: string): Promise<void> {
  const { error } = await supabase.rpc('add_nonconformity_photo', { p_nc: ncId, p_attachment: attachmentId })
  if (error) throw error
}
