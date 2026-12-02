import { supabase } from '@/services/supabase'

export async function workspaceAccess(orgId: string) {
  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError) throw userError
  if (!user) return { staff: false, edit: false, manageUsers: false }
  const { data, error } = await supabase.from('organization_members').select('role, can_manage_users, organizations!inner(id)')
    .eq('organization_id', orgId).eq('profile_id', user.id).eq('status', 'active').maybeSingle()
  if (error) throw error
  const edit = data?.role === 'admin' || data?.role === 'engineer'
  return {
    staff: edit || data?.role === 'collaborator',
    edit,
    manageUsers: data?.role === 'admin' || (data?.role === 'engineer' && data.can_manage_users),
  }
}
