// Painel da plataforma (ADR-0009). Tudo passa por RPCs platform_*: o banco recusa quem não é admin da plataforma.
import { supabase } from '@/services/supabase'
import type { Database } from '@/shared/types/database'

export type PlatformOrganization = Database['public']['Functions']['platform_organizations']['Returns'][number]
export type Announcement = Database['public']['Tables']['platform_announcements']['Row']
export type LegalKind = Database['public']['Enums']['legal_document_kind']

export type PlatformOverview = {
  organizations: number
  organizations_suspended: number
  users: number
  users_confirmed: number
  active_7d: number
  active_30d: number
  members_by_role: Partial<Record<Database['public']['Enums']['member_role'], number>>
  invitations_open: number
  organizations_by_month: Array<{ month: string; count: number }>
}

export async function isPlatformAdmin(): Promise<boolean> {
  const { data, error } = await supabase.rpc('platform_is_admin')
  if (error) return false
  return data === true
}

export async function platformOverview(): Promise<PlatformOverview> {
  const { data, error } = await supabase.rpc('platform_overview')
  if (error) throw error
  return data as unknown as PlatformOverview
}

export async function platformOrganizations(): Promise<PlatformOrganization[]> {
  const { data, error } = await supabase.rpc('platform_organizations')
  if (error) throw error
  return data ?? []
}

export async function setSuspension(orgId: string, suspend: boolean, reason?: string) {
  const { error } = await supabase.rpc('platform_set_suspension', { p_org: orgId, p_suspend: suspend, p_reason: reason })
  if (error) throw error
}

/** Avisos visíveis ao usuário (a RLS filtra os ativos; o admin da plataforma vê todos). */
export async function listAnnouncements(): Promise<Announcement[]> {
  const { data, error } = await supabase
    .from('platform_announcements')
    .select('*')
    .order('starts_at', { ascending: false })
    .limit(50)
  if (error) throw error
  return data ?? []
}

export function isActive(a: Announcement, now = new Date()): boolean {
  return !a.archived_at && new Date(a.starts_at) <= now && (!a.ends_at || new Date(a.ends_at) > now)
}

export async function createAnnouncement(input: { title: string; body: string; level: 'info' | 'warning'; endsAt?: string }) {
  const { error } = await supabase.rpc('platform_create_announcement', {
    p_title: input.title,
    p_body: input.body,
    p_level: input.level,
    p_ends_at: input.endsAt ? new Date(input.endsAt).toISOString() : undefined,
  })
  if (error) throw error
}

export async function archiveAnnouncement(id: string) {
  const { error } = await supabase.rpc('platform_archive_announcement', { p_id: id })
  if (error) throw error
}

export async function publishLegalDocument(input: { kind: LegalKind; version: string; content: string; isDraft: boolean }) {
  const { error } = await supabase.rpc('platform_publish_legal_document', {
    p_kind: input.kind,
    p_version: input.version,
    p_content: input.content,
    p_is_draft: input.isDraft,
  })
  if (error) throw error
}
