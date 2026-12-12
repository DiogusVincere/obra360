// #55 (template v2 do PDF do RDO): clicar no link de download já vencido gera um link novo e não pode tirar a tela do
// app do ar. A função rdo-pdf é simulada (o CI não tem as credenciais de renderização); o resto é o app real.
// Dados DEMONSTRATIVOS.
import { randomUUID } from 'node:crypto'
import { expect, test, type Route } from '@playwright/test'
import { admin, fieldScenario, signIn, userClient, type FieldScenario } from './support'

/** Administrador DEMONSTRATIVO na empresa/obra do cenário de campo (a mesma regra do teste de CSP do PDF). */
async function addAdmin(s: FieldScenario): Promise<FieldScenario> {
  const db = admin()
  const tag = randomUUID().slice(0, 8)
  const email = `admin-${tag}@teste.local`
  const password = `Teste-${randomUUID()}`
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await db.from('organization_members').insert({ organization_id: s.orgId, profile_id: data.user.id, role: 'admin',
    can_validate: true, can_publish: true, can_manage_users: true, created_by: s.userId }))
  check(await db.from('profiles').update({ full_name: `Administrador ${tag} DEMONSTRATIVO` }).eq('id', data.user.id))
  return { ...s, userId: data.user.id, email, password }
}

function saoPauloToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date())
  return ['year', 'month', 'day'].map((t) => parts.find((p) => p.type === t)?.value).join('-')
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' }

test('PDF do RDO: link vencido renova o link sem tirar a tela do app', async ({ context, page }) => {
  const boss = await addAdmin(await fieldScenario())
  const client = await userClient(boss)
  const { error } = await client.rpc('save_daily_report_draft', {
    p_org: boss.orgId, p_project: boss.projectId, p_report: randomUUID(), p_date: saoPauloToday(), p_revision: 0,
    p_workforce: [{ id: randomUUID(), role_name: 'Equipe DEMONSTRATIVA', own_or_third: 'own', quantity: 2 }],
    p_morning: 'sun', p_afternoon: 'cloud', p_workable_morning: true, p_workable_afternoon: true,
  })
  if (error) throw error

  let calls = 0
  await context.route('**/functions/v1/rdo-pdf', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    calls += 1
    const id = randomUUID()
    const path = `/storage/v1/object/sign/org-files/org/${boss.orgId}/project/${boss.projectId}/rdo/${id}/display?token=demonstrativo-${calls}`
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' },
      body: JSON.stringify({ id, path, sha256: 'a'.repeat(64) }) })
  })
  // O link assinado simulado não existe no Storage: qualquer navegação para ele vira uma página de erro.
  await context.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 400, body: '{"error":"InvalidJWT"}' }))

  await signIn(context, boss)
  await page.clock.install()
  page.on('dialog', (d) => void d.accept())
  const rdo = `/org/${boss.orgId}/obras/${boss.projectId}/rdo`
  await page.goto(rdo)
  await page.getByRole('button', { name: 'Fechar RDO' }).click()
  await expect(page.getByRole('heading', { name: 'RDO fechado' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Gerar PDF' }).click()
  await expect(page.getByText(/^PDF pronto\./)).toBeVisible()
  expect(calls).toBe(1)

  // Passa da validade do link (5 min) e clica: a tela pede um link novo e continua no RDO.
  await page.clock.fastForward('06:00')
  const firstHref = await page.getByRole('link', { name: 'Baixar PDF' }).getAttribute('href')
  await page.getByRole('link', { name: 'Baixar PDF' }).click()
  await expect.poll(() => calls).toBe(2)
  await expect(page.getByText('Link renovado. Toque em Baixar PDF de novo.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Baixar PDF' })).not.toHaveAttribute('href', firstHref as string)
  await expect(page.getByRole('link', { name: 'Baixar PDF' })).toBeFocused()
  expect(context.pages().length, 'nenhuma aba nova').toBe(1)
  expect(new URL(page.url()).pathname, 'a aba do app continua no RDO').toBe(rdo)
  await expect(page.getByRole('heading', { name: 'RDO fechado' })).toBeVisible()
})
