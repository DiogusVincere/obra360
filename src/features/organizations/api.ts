import { supabase } from '@/services/supabase'
import type { Database } from '@/shared/types/database'

export type MemberRole = Database['public']['Enums']['member_role']
export type LegalDocument = Pick<Database['public']['Tables']['legal_documents']['Row'], 'id' | 'kind' | 'version' | 'content' | 'is_draft'>

/** Versão vigente de cada documento legal (a que o usuário vê e aceita). */
export async function latestLegalDocuments(kinds: Array<LegalDocument['kind']>): Promise<LegalDocument[]> {
  const { data, error } = await supabase
    .from('legal_documents')
    .select('id, kind, version, content, is_draft, published_at')
    .in('kind', kinds)
    .order('published_at', { ascending: false })
    .order('id', { ascending: false }) // mesmo desempate de app.latest_document_ids
  if (error) throw error
  const seen = new Set<string>()
  return (data ?? []).filter((d) => (seen.has(d.kind) ? false : (seen.add(d.kind), true)))
}

/**
 * Vínculos ativos do PRÓPRIO usuário (a RLS deixa a equipe ver todos os membros da org). `retry` falso, aqui e nas duas
 * leituras seguintes: sem rede falha na hora, para a tela oferecer as obras guardadas no aparelho (ADR-0003).
 */
export async function myMemberships(profileId: string, retry = true) {
  const { data, error } = await supabase
    .from('organization_members')
    .select('id, role, status, organization_id, organizations(name)')
    .eq('profile_id', profileId)
    .eq('status', 'active')
    .retry(retry)
  if (error) throw error
  return data ?? []
}

/** Das obras pedidas, as que a pessoa ainda pode abrir (RLS `projects_select`). Até 100 por vez. */
export async function readableProjects(ids: string[]): Promise<string[]> {
  const { data, error } = await supabase.from('projects').select('id').in('id', ids).retry(false)
  if (error) throw error
  return data.map((p) => p.id)
}

export async function getOrganization(orgId: string, retry = true) {
  const { data, error } = await supabase.from('organizations').select('id, name, legal_name').eq('id', orgId).retry(retry).maybeSingle()
  if (error) throw error
  return data
}

export type CompanyData = { name: string; legal_name: string | null; cnpj: string | null }

export async function getCompanyData(orgId: string): Promise<CompanyData | null> {
  const { data, error } = await supabase.from('organizations').select('name, legal_name, cnpj').eq('id', orgId).maybeSingle()
  if (error) throw error
  return data
}

/** Só o administrador grava (política organizations_update); `.single()` faz a RLS que não alterou nada virar erro. */
export async function updateCompanyData(orgId: string, input: { legal_name: string | null; cnpj: string | null }) {
  const { error } = await supabase.from('organizations').update(input).eq('id', orgId).select('id').single()
  if (error) throw error
}

export async function createOrganization(input: { name: string; legalName?: string; cnpj?: string; fullName?: string; documentIds: string[] }) {
  const { data, error } = await supabase.rpc('create_organization', {
    p_name: input.name,
    p_document_ids: input.documentIds,
    p_legal_name: input.legalName,
    p_cnpj: input.cnpj,
    p_full_name: input.fullName,
  })
  if (error) throw error
  return data
}

/**
 * Empresa que esta pessoa acabou de criar como administradora (com um dos nomes enviados, desde `since`). Serve para não repetir uma criação
 * cuja resposta se perdeu: o RPC já gravou, e criar de novo faria uma segunda empresa. Sem rede, falha na hora.
 */
/** Empresas que a pessoa já administra: antes de enviar, para nunca aceitar uma delas como "acabou de criar". */
export async function listMyAdminOrganizationIds(profileId: string): Promise<string[]> {
  const { data, error } = await supabase.from('organization_members').select('organization_id')
    .eq('profile_id', profileId).eq('role', 'admin').eq('status', 'active').retry(false)
  if (error) throw error
  return (data ?? []).map((m) => m.organization_id)
}

export async function findJustCreatedOrganization(
  profileId: string, names: string[], since: string, knownIds: string[] = [],
): Promise<{ id: string; name: string } | null> {
  const { data, error } = await supabase
    .from('organization_members')
    .select('organization_id, organizations(name)')
    .eq('profile_id', profileId)
    .eq('role', 'admin')
    .eq('status', 'active')
    .gte('created_at', since)
    .retry(false)
  if (error) throw error
  const wanted = new Set(names.map((n) => n.trim().toLowerCase()))
  const known = new Set(knownIds)
  const found = (data ?? []).find((m) => !known.has(m.organization_id) && m.organizations && wanted.has(m.organizations.name.trim().toLowerCase()))
  return found?.organizations ? { id: found.organization_id, name: found.organizations.name } : null
}

export async function listMembers(orgId: string) {
  const { data, error } = await supabase
    .from('organization_members')
    .select('id, role, status, can_validate, can_publish, can_manage_users, profiles(full_name, professional_council, council_number)')
    .eq('organization_id', orgId)
    .order('created_at')
  if (error) throw error
  return data ?? []
}

export type MyPermissions = { memberId: string; role: MemberRole; canManageUsers: boolean }

/** Permissões do usuário na organização (a autorização real é da RLS; isto só ajusta a interface). */
export async function myPermissions(orgId: string, profileId: string, retry = true): Promise<MyPermissions | null> {
  const { data, error } = await supabase
    .from('organization_members')
    .select('id, role, can_manage_users')
    .eq('organization_id', orgId)
    .eq('profile_id', profileId)
    .eq('status', 'active')
    .retry(retry)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return { memberId: data.id, role: data.role, canManageUsers: canManageUsers(data.role, data.can_manage_users) }
}

export function canManageUsers(role: MemberRole, flag: boolean): boolean {
  return role === 'admin' || (role === 'engineer' && flag)
}

export type MemberStatus = 'active' | 'suspended' | 'revoked'

/** Suspende, reativa ou retira (status "revoked") uma pessoa da empresa. As regras ficam no banco (guard_member_change). */
export async function setMemberStatus(memberId: string, status: MemberStatus) {
  const { error } = await supabase.from('organization_members').update({ status }).eq('id', memberId).select('id').single()
  if (error?.code === 'PGRST116') {
    throw Object.assign(new Error('Não foi possível alterar: você não tem mais permissão para esta pessoa. Atualize a página.'), { code: 'PGRST116' })
  }
  if (error && /ao menos um administrador ativo/.test(error.message)) {
    throw Object.assign(new Error('Esta é a única pessoa administradora ativa da empresa. Convide outra pessoa como administradora antes de suspender ou retirar esta.'), { code: error.code })
  }
  if (error) throw error
}

export async function setCanValidate(memberId: string, value: boolean) {
  // .select().single(): se a RLS filtra a linha (a pessoa perdeu a permissão com a tela aberta), nada muda e isto tem de falhar.
  const { error } = await supabase.from('organization_members').update({ can_validate: value }).eq('id', memberId).select('id').single()
  if (error?.code === 'PGRST116') {
    // O code fica: quem chama distingue recusa de resposta perdida.
    throw Object.assign(new Error('Não foi possível alterar: você não tem mais permissão para esta pessoa. Atualize a página.'), { code: 'PGRST116' })
  }
  if (error) throw error
}

export async function listInvitations(orgId: string) {
  const { data, error } = await supabase
    .from('invitations')
    .select('id, email, role, expires_at, used_at, revoked_at, created_at')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data ?? []
}

export async function createInvitation(orgId: string, email: string, role: MemberRole, canValidate = false) {
  const { data, error } = await supabase.rpc('create_invitation', { p_org: orgId, p_email: email, p_role: role, p_can_validate: canValidate })
  if (error) throw error
  const row = data?.[0]
  if (!row) throw new Error('Convite não criado')
  return { ...row, link: `${window.location.origin}/convite/${row.token}` }
}

export async function revokeInvitation(id: string) {
  const { error } = await supabase.rpc('revoke_invitation', { p_invitation_id: id })
  if (error) throw error
}

export async function getInvitation(token: string) {
  const { data, error } = await supabase.rpc('get_invitation', { p_token: token })
  if (error) throw error
  return data?.[0] ?? null
}

export async function acceptInvitation(token: string, documentIds: string[], fullName: string) {
  const { data, error } = await supabase.rpc('accept_invitation', { p_token: token, p_document_ids: documentIds, p_full_name: fullName })
  if (error) throw error
  return data
}

/** Perfil do próprio usuário (RLS: cada pessoa lê e altera só o seu). */
export async function getMyProfile(profileId: string) {
  const { data, error } = await supabase.from('profiles')
    .select('full_name, professional_council, council_number, council_uf').eq('id', profileId).maybeSingle()
  if (error) throw error
  return data
}

export async function updateMyProfile(profileId: string, values: Database['public']['Tables']['profiles']['Update']) {
  const { error } = await supabase.from('profiles').update(values).eq('id', profileId).select('id').single()
  if (error) throw error
}

/** US-03: validação técnica sem registro profissional gera alerta (não bloqueia). */
export function validationWarning(profile: { professional_council: string | null; council_number: string | null } | null, canValidate: boolean): string | null {
  if (!canValidate) return null
  if (!profile?.professional_council || !profile.council_number) {
    return 'Atenção: esta pessoa pode validar serviços, mas não tem registro profissional (CREA/CAU/CFT/CRT) informado no perfil.'
  }
  return null
}
