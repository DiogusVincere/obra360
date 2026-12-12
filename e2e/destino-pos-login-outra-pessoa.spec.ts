// Destino pós-login não passa de uma pessoa para outra na mesma aba (#36, G-03 #5). Dados DEMONSTRATIVOS.
// Requer o Mailpit da stack local: o link mágico precisa ser pedido pela tela (PKCE no mesmo navegador).
import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { admin, fieldScenario } from './support'

const MAILPIT = process.env.E2E_MAILPIT_URL ?? 'http://127.0.0.1:54324'

type MailpitSummary = { ID: string; Created: string; To: { Address: string }[] }

/** Link mágico mais recente enviado a `email` depois de `since` (ignora mensagens antigas e de outros destinatários). */
async function magicLink(email: string, since: number): Promise<string> {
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

async function requestLink(page: Page, email: string) {
  await page.getByLabel('E-mail').fill(email)
  await page.getByRole('button', { name: 'Enviar link de acesso' }).click()
  await expect(page.getByText('Link enviado para')).toBeVisible()
}

async function inviteFor(email: string): Promise<string> {
  const db = admin(); const tag = randomUUID().slice(0, 6); const password = `Teste-${randomUUID()}`
  const adm = await db.auth.admin.createUser({ email: `adm-${tag}@teste.local`, password, email_confirm: true })
  if (adm.error) throw adm.error
  const org = randomUUID()
  await db.from('organizations').insert({ id: org, name: `Construtora ${tag} DEMONSTRATIVO`, created_by: adm.data.user.id }).throwOnError()
  await db.from('organization_members').insert({ organization_id: org, profile_id: adm.data.user.id, role: 'admin', created_by: adm.data.user.id }).throwOnError()
  const client = createClient(process.env.E2E_SUPABASE_URL as string, process.env.E2E_ANON_KEY as string, { auth: { persistSession: false } })
  await client.auth.signInWithPassword({ email: `adm-${tag}@teste.local`, password })
  const { data, error } = await client.rpc('create_invitation', { p_org: org, p_email: email, p_role: 'collaborator' })
  if (error) throw error
  return (data as { token: string }[])[0].token
}

test('A pede o link pelo convite e não usa; B entra na mesma aba e cai no início dele, não no convite de A', async ({ page }) => {
  const a = await fieldScenario()
  const b = await fieldScenario()
  const token = await inviteFor(a.email)

  await page.goto(`/convite/${token}`)
  await page.getByRole('link', { name: 'Entrar para aceitar' }).click()
  await expect(page).toHaveURL(/\/entrar$/)
  await requestLink(page, a.email) // A não abre o link

  await page.goto('/entrar')
  const since = Date.now()
  await requestLink(page, b.email)
  await page.goto(await magicLink(b.email, since))

  await expect(page).toHaveURL(new RegExp(`/org/${b.orgId}`))
  expect(page.url()).not.toContain(token)
  await expect(page.getByText(token)).toHaveCount(0)
  expect(await page.evaluate(() => sessionStorage.getItem('obra360.postLoginNext'))).toBeNull()
})
