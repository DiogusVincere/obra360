// Acesso somente leitura do Portal do Cliente — consome exclusivamente RPCs SECURITY DEFINER do portal.
// Nunca lê tabelas internas nem calcula progresso ao vivo.
import { supabase } from '@/services/supabase'
import type { DocumentCategory, ProjectStatus, ProjectUpdateType } from './labels'
import { parsePublishedSnapshot, type PublishedSnapshot } from './snapshot'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

export type PortalProjectSummary = {
  project_id: string
  organization_id: string
  organization_name: string
  organization_brand_color: string | null
  organization_logo_path: string | null
  client_name: string
  project_name: string
  status: ProjectStatus
  address_summary: string | null
  planned_start: string | null
  planned_end: string | null
  actual_start: string | null
  handover_on: string | null
  warranty_until: string | null
  published_physical: number | null
  published_validated: number | null
  published_at: string | null
  last_update_title: string | null
  last_update_published_at: string | null
  cover_photo_id: string | null
}

export type PortalProjectDetail = {
  project_id: string
  organization_id: string
  organization_name: string
  organization_brand_color: string | null
  organization_logo_path: string | null
  client_name: string
  project_name: string
  description: string | null
  status: ProjectStatus
  address_summary: string | null
  planned_start: string | null
  planned_end: string | null
  actual_start: string | null
  actual_end: string | null
  handover_on: string | null
  warranty_until: string | null
  technical_responsible: string | null
  cover_photo_id: string | null
  published_snapshot: PublishedSnapshot | null
}

export type PortalPhotoItem = {
  attachment_id: string
  wbs_node_id: string
  service_name: string
  group_id: string | null
  group_name: string | null
  captured_at: string | null
  uploaded_at: string | null
  description: string | null
  location_text: string | null
  is_hidden_work: boolean
  width: number | null
  height: number | null
}

export type PortalPhotoPage = {
  items: PortalPhotoItem[]
  totalCount: number
  hiddenCount: number
}

export type PortalUpdateItem = {
  id: string
  type: ProjectUpdateType
  title: string
  body: string
  published_at: string
  author_name: string | null
  wbs_node_id: string | null
  wbs_node_name: string | null
}

export type PortalUpdatePage = {
  items: PortalUpdateItem[]
  totalCount: number
}

export type PortalDocumentItem = {
  document_id: string
  title: string
  category: DocumentCategory
  version_id: string
  version: number
  attachment_id: string
  published_at: string
}

const toNumberOrNull = (value: number | string | null | undefined): number | null => {
  if (value === null || value === undefined) return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

export async function listPortalProjects(): Promise<PortalProjectSummary[]> {
  const { data, error } = await supabase.rpc('portal_list_projects')
  if (error) throw error
  return (data ?? []).map((row) => ({
    ...row,
    published_physical: toNumberOrNull(row.published_physical),
    published_validated: toNumberOrNull(row.published_validated),
  }))
}

export async function getPortalProject(projectId: string): Promise<PortalProjectDetail | null> {
  if (!isUuid(projectId)) return null
  const { data, error } = await supabase.rpc('portal_get_project', { p_project: projectId })
  if (error) throw error
  const row = data?.[0]
  if (!row) return null
  return {
    project_id: row.project_id,
    organization_id: row.organization_id,
    organization_name: row.organization_name,
    organization_brand_color: row.organization_brand_color,
    organization_logo_path: row.organization_logo_path,
    client_name: row.client_name,
    project_name: row.project_name,
    description: row.description,
    status: row.status,
    address_summary: row.address_summary,
    planned_start: row.planned_start,
    planned_end: row.planned_end,
    actual_start: row.actual_start,
    actual_end: row.actual_end,
    handover_on: row.handover_on,
    warranty_until: row.warranty_until,
    technical_responsible: row.technical_responsible,
    cover_photo_id: row.cover_photo_id,
    published_snapshot: parsePublishedSnapshot(row.published_snapshot),
  }
}

export async function listPortalPhotos(input: {
  projectId: string
  hiddenOnly?: boolean
  groupId?: string | null
  nodeId?: string | null
  limit?: number
  offset?: number
}): Promise<PortalPhotoPage> {
  if (!isUuid(input.projectId)) return { items: [], totalCount: 0, hiddenCount: 0 }
  const { data, error } = await supabase.rpc('portal_list_project_photos', {
    p_project: input.projectId,
    p_hidden_only: input.hiddenOnly ?? false,
    p_group_id: isUuid(input.groupId) ? input.groupId : undefined,
    p_node_id: isUuid(input.nodeId) ? input.nodeId : undefined,
    p_limit: input.limit ?? 24,
    p_offset: input.offset ?? 0,
  })
  if (error) throw error
  const rows = data ?? []
  const first = rows[0]
  return {
    items: rows.map((row) => ({
      attachment_id: row.attachment_id,
      wbs_node_id: row.wbs_node_id,
      service_name: row.service_name,
      group_id: row.group_id,
      group_name: row.group_name,
      captured_at: row.captured_at,
      uploaded_at: row.uploaded_at,
      description: row.description,
      location_text: row.location_text,
      is_hidden_work: row.is_hidden_work,
      width: row.width,
      height: row.height,
    })),
    totalCount: first ? Number(first.total_count) : 0,
    hiddenCount: first ? Number(first.hidden_count) : 0,
  }
}

export async function listPortalUpdates(input: {
  projectId: string
  type?: ProjectUpdateType | null
  limit?: number
  offset?: number
}): Promise<PortalUpdatePage> {
  if (!isUuid(input.projectId)) return { items: [], totalCount: 0 }
  const { data, error } = await supabase.rpc('portal_list_project_updates', {
    p_project: input.projectId,
    p_type: input.type ?? undefined,
    p_limit: input.limit ?? 15,
    p_offset: input.offset ?? 0,
  })
  if (error) throw error
  const rows = data ?? []
  const first = rows[0]
  return {
    items: rows.map((row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      body: row.body,
      published_at: row.published_at,
      author_name: row.author_name,
      wbs_node_id: row.wbs_node_id,
      wbs_node_name: row.wbs_node_name,
    })),
    totalCount: first ? Number(first.total_count) : 0,
  }
}

export async function listPortalDocuments(projectId: string): Promise<PortalDocumentItem[]> {
  if (!isUuid(projectId)) return []
  const { data, error } = await supabase.rpc('portal_list_project_documents', { p_project: projectId })
  if (error) throw error
  return data ?? []
}
