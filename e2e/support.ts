// Apoio aos E2E: dados DEMONSTRATIVOS criados com a chave de serviço da stack LOCAL e login por senha de teste.
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, type BrowserContext, type Page } from '@playwright/test'

const url = () => process.env.E2E_SUPABASE_URL as string
/**
 * Falha na hora se a chave de serviço receber erro HTTP (permission denied, linha inexistente em .single(), etc.).
 * O cliente do Supabase não lança erro: sem isto, um teste que não confere `error` lê `data` vazio e segue.
 */
async function failOnError(input: RequestInfo | URL, init?: RequestInit) {
  const response = await fetch(input, init)
  if (!response.ok) {
    const path = new URL(typeof input === 'string' || input instanceof URL ? input : input.url).pathname
    const body = (await response.clone().text()).slice(0, 300)
    throw new Error(`E2E: chave de serviço recebeu ${response.status} em ${init?.method ?? 'GET'} ${path}: ${body}`)
  }
  return response
}

export const admin = (): SupabaseClient => createClient(url(), process.env.E2E_SERVICE_ROLE_KEY as string,
  { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: failOnError } })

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

/** Chave da sessão do Supabase no localStorage do app. */
export const authStorageKey = () => `sb-${new URL(url()).hostname.split('.')[0]}-auth-token`

/** Sessão (JSON do supabase-js) de um usuário de teste, entrando com a senha de teste. */
export async function loginSession(s: FieldScenario) {
  const client = createClient(url(), process.env.E2E_ANON_KEY as string, { auth: { persistSession: false } })
  const { data, error } = await client.auth.signInWithPassword({ email: s.email, password: s.password })
  if (error) throw error
  return JSON.stringify(data.session)
}

/** Entra com a senha de teste e grava a sessão no armazenamento do app antes de abrir a página. */
export async function signIn(context: BrowserContext, s: FieldScenario) {
  const value = await loginSession(s)
  await context.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v) },
    [authStorageKey(), value] as const)
}

/** Outro usuário DEMONSTRATIVO na empresa do cenário (engenheiro ou cliente vinculado à obra). */
export async function addUser(s: FieldScenario, role: 'engineer' | 'client'): Promise<FieldScenario> {
  const db = admin()
  const tag = randomUUID().slice(0, 8)
  const email = `${role}-${tag}@teste.local`
  const password = `Teste-${randomUUID()}`
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await db.from('organization_members').insert({ organization_id: s.orgId, profile_id: data.user.id, role,
    created_by: s.userId }))
  if (role === 'client') {
    const clientId = randomUUID()
    check(await db.from('clients').insert({ id: clientId, organization_id: s.orgId, name: `Cliente ${tag} DEMONSTRATIVO`,
      email, person_type: 'PF', profile_id: data.user.id, created_by: s.userId }))
    check(await db.from('project_clients').insert({ organization_id: s.orgId, project_id: s.projectId, client_id: clientId,
      created_by: s.userId }))
  }
  return { ...s, userId: data.user.id, email, password }
}

/** Cliente do Supabase logado como o usuário (para chamar a função de fotos como ele). */
export async function userClient(s: FieldScenario) {
  const client = createClient(url(), process.env.E2E_ANON_KEY as string, { auth: { persistSession: false } })
  const { error } = await client.auth.signInWithPassword({ email: s.email, password: s.password })
  if (error) throw error
  return client
}

const MAILPIT = process.env.E2E_MAILPIT_URL ?? 'http://127.0.0.1:54324'

type MailpitSummary = { ID: string; Created: string; To: { Address: string }[] }

/** Link mágico mais recente enviado a `email` depois de `since` (ignora mensagens antigas e de outros destinatários). */
export async function magicLink(email: string, since: number): Promise<string> {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    const list = await res.json() as { messages?: MailpitSummary[] }
    const fresh = (list.messages ?? [])
      .filter((m) => m.To.some((t) => t.Address.toLowerCase() === email.toLowerCase()) && Date.parse(m.Created) >= since - 2000)
      .sort((x, y) => Date.parse(y.Created) - Date.parse(x.Created))
    const latest = fresh[0]
    if (latest) {
      const msg = await (await fetch(`${MAILPIT}/api/v1/message/${latest.ID}`)).json() as { Text: string }
      const url = msg.Text.match(/https?:\/\/\S+verify\S+/)?.[0]
      if (url) return url.replace(/[)\]>]+$/, '')
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`link mágico não chegou para ${email}`)
}

/** Código do mesmo e-mail do link, para entrar sem abrir o link (app instalado). */
export async function emailCode(email: string, since: number): Promise<string> {
  await magicLink(email, since) // espera a mensagem chegar
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
  const list = await res.json() as { messages: MailpitSummary[] }
  const latest = list.messages.sort((x, y) => Date.parse(y.Created) - Date.parse(x.Created))[0] as MailpitSummary
  const msg = await (await fetch(`${MAILPIT}/api/v1/message/${latest.ID}`)).json() as { HTML: string }
  const code = msg.HTML.match(/id="codigo">\s*(\d+)\s*</)?.[1]
  if (!code) throw new Error(`e-mail sem código para ${email}`)
  return code
}

/** Pede o link de acesso pela tela de login. */
export async function requestLink(page: Page, email: string) {
  await page.getByLabel('E-mail').fill(email)
  await page.getByRole('button', { name: 'Enviar link de acesso' }).click()
  await expect(page.getByText('Link enviado para')).toBeVisible()
}

/** Administrador DEMONSTRATIVO na empresa/obra do cenário de campo. */
export async function addAdmin(s: FieldScenario, name = 'Administrador'): Promise<FieldScenario> {
  const db = admin()
  const tag = randomUUID().slice(0, 8)
  const email = `admin-${tag}@teste.local`
  const password = `Teste-${randomUUID()}`
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await db.from('organization_members').insert({ organization_id: s.orgId, profile_id: data.user.id, role: 'admin',
    can_validate: true, can_publish: true, can_manage_users: true, created_by: s.userId }))
  // Sem o tag: nomes com 7+ dígitos seguidos são ocultados como telefone, e o tag hex às vezes tem essa sequência.
  check(await db.from('profiles').update({ full_name: `${name} DEMONSTRATIVO` }).eq('id', data.user.id))
  return { ...s, userId: data.user.id, email, password }
}
