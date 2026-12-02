import { supabase } from '@/services/supabase'

export async function listProjectLinks(orgId: string, projectId: string) {
  const [clients, members] = await Promise.all([
    supabase.from('project_clients').select('id, client_id, archived_at, clients(name)')
      .eq('organization_id', orgId).eq('project_id', projectId),
    supabase.from('project_members').select('id, profile_id, archived_at')
      .eq('organization_id', orgId).eq('project_id', projectId),
  ])
  if (clients.error) throw clients.error
  if (members.error) throw members.error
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
    : await supabase.from('project_members').insert({ organization_id: orgId, project_id: projectId, profile_id: profileId })
  if (error) throw error
}
