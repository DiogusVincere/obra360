// Apoio aos E2E: dados DEMONSTRATIVOS criados com a chave de serviço da stack LOCAL e login por senha de teste.
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { BrowserContext } from '@playwright/test'

const url = () => process.env.E2E_SUPABASE_URL as string
export const admin = (): SupabaseClient => createClient(url(), process.env.E2E_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false } })

export type FieldScenario = { orgId: string; projectId: string; nodeId: string; userId: string; email: string; password: string }

/** Empresa, obra e um serviço; usuário colaborador da obra com permissão de atualizar serviços. */
export async function fieldScenario(): Promise<FieldScenario> {
  const db = admin()
  const tag = randomUUID().slice(0, 8)
  const email = `campo-${tag}@teste.local`
  const password = `Teste-${randomUUID()}`
  const { data: created, error: userError } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (userError) throw userError
  const userId = created.user.id
  const orgId = randomUUID()
  const projectId = randomUUID()
  const nodeId = randomUUID()
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await db.from('organizations').insert({ id: orgId, name: `Construtora ${tag} (DEMONSTRATIVO)`, created_by: userId }))
  check(await db.from('organization_members').insert({ organization_id: orgId, profile_id: userId, role: 'collaborator', created_by: userId }))
  check(await db.from('projects').insert({ id: projectId, organization_id: orgId, code: `E2E-${tag}`, name: `Obra ${tag} DEMONSTRATIVO`,
    type: 'residential_new', contract_mode: 'lump_sum', status: 'in_progress', created_by: userId }))
  check(await db.from('project_members').insert({ organization_id: orgId, project_id: projectId, profile_id: userId,
    can_update_services: true, created_by: userId }))
  check(await db.from('wbs_nodes').insert({ id: nodeId, organization_id: orgId, project_id: projectId, kind: 'service',
    name: 'Alvenaria DEMONSTRATIVO', measurement_method: 'percent', created_by: userId }))
  return { orgId, projectId, nodeId, userId, email, password }
}

/** Entra com a senha de teste e grava a sessão no armazenamento do app antes de abrir a página. */
export async function signIn(context: BrowserContext, s: FieldScenario) {
  const client = createClient(url(), process.env.E2E_ANON_KEY as string, { auth: { persistSession: false } })
  const { data, error } = await client.auth.signInWithPassword({ email: s.email, password: s.password })
  if (error) throw error
  const key = `sb-${new URL(url()).hostname.split('.')[0]}-auth-token`
  await context.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v) },
    [key, JSON.stringify(data.session)] as const)
}
