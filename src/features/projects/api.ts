import { supabase } from '@/services/supabase'

export async function listProjectLinks(orgId: string, projectId: string) {
  const [clients, members] = await Promise.all([
    supabase.from('project_clients').select('id, client_id, archived_at, clients(name)')
      .eq('organization_id', orgId).eq('project_id', projectId),
    supabase.from('project_members').select('id, profile_id, can_update_services, archived_at')
      .eq('organization_id', orgId).eq('project_id', projectId),
  ])
  if (clients.error) throw clients.error
  if (members.error) throw members.error
  if (clients.data.some((link) => !link.clients)) {
    const { data, error } = await supabase.rpc('list_c01_client_contacts', { p_org: orgId, p_project: projectId })
    if (error) throw error
    const contactNames = new Map(data.map((contact) => [contact.id, contact.name]))
    return {
      clients: clients.data.map((link) => {
        const name = contactNames.get(link.client_id)
        return { ...link, clients: link.clients ?? (name ? { name } : null) }
      }),
      members: members.data,
    }
  }
  return { clients: clients.data, members: members.data }
}

export async function listAvailableProjectClients(orgId: string) {
  const { data, error } = await supabase.from('clients').select('id, name').eq('organization_id', orgId)
    .is('archived_at', null).order('name')
  if (error) throw error
  return data
}

export async function listAvailableProjectMembers(orgId: string) {
  const { data, error } = await supabase.from('organization_members').select('profile_id, profiles(full_name)')
    .eq('organization_id', orgId).eq('role', 'collaborator').eq('status', 'active')
  if (error) throw error
  return data.map((member) => ({ id: member.profile_id, name: member.profiles?.full_name || 'Colaborador' }))
}

export async function setProjectClient(orgId: string, projectId: string, clientId: string, linkId: string | undefined, archive: boolean) {
  const { error } = linkId
    ? await supabase.from('project_clients').update({ archived_at: archive ? new Date().toISOString() : null })
      .eq('organization_id', orgId).eq('project_id', projectId).eq('id', linkId).select('id').single()
    : await supabase.from('project_clients').insert({ organization_id: orgId, project_id: projectId, client_id: clientId })
  if (error) throw error
}

export async function setProjectMember(orgId: string, projectId: string, profileId: string, linkId: string | undefined, archive: boolean) {
  const { error } = linkId
    ? await supabase.from('project_members').update({ archived_at: archive ? new Date().toISOString() : null })
      .eq('organization_id', orgId).eq('project_id', projectId).eq('id', linkId).select('id').single()
    : await supabase.from('project_members').insert({ organization_id: orgId, project_id: projectId, profile_id: profileId, can_update_services: true })
  if (error) throw error
}

/** Liga/desliga "Pode lançar progresso e fotos". Quem pode alterar é decidido pela RLS (admin/engenheiro da empresa). */
export async function setProjectMemberCanUpdate(orgId: string, projectId: string, linkId: string, value: boolean) {
  const { error } = await supabase.from('project_members').update({ can_update_services: value })
    .eq('organization_id', orgId).eq('project_id', projectId).eq('id', linkId).select('id').single()
  if (error) throw error
}
