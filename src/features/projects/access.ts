import { AuthSessionMissingError } from '@supabase/supabase-js'
import { supabase } from '@/services/supabase'
import { NO_ABORT } from '@/shared/lib/abort'

export async function workspaceAccess(orgId: string, signal: AbortSignal = NO_ABORT) {
  // Sessão do aparelho, sem ida ao servidor de autenticação: o id só filtra a consulta, e quem decide é a RLS, que
  // valida o token em toda requisição (PERF-04: uma volta de rede a menos em cada tela, o que pesa no 4G da obra).
  const { data: { session }, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  const user = session?.user
  // Sessão que sumiu (saída em outra aba) é falha da leitura, como no getUser: "sem permissão" iria para a cópia.
  if (!user) throw new AuthSessionMissingError()
  const { data, error } = await supabase.from('organization_members').select('role, can_manage_users, organizations!inner(id)')
    .eq('organization_id', orgId).eq('profile_id', user.id).eq('status', 'active')
    // Sem nova tentativa automática do supabase-js (1 s, 2 s, 4 s em GET): sem rede, falha na hora e a tela usa a
    // cópia do aparelho, como fazia o getUser que esta consulta substituiu (o modo campo não espera 7 s).
    .retry(false).abortSignal(signal).maybeSingle()
  if (error) throw error
  const edit = data?.role === 'admin' || data?.role === 'engineer'
  return {
    staff: edit || data?.role === 'collaborator',
    edit,
    manageUsers: data?.role === 'admin' || (data?.role === 'engineer' && data.can_manage_users),
  }
}
