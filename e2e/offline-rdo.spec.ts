import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test, type Page } from '@playwright/test'
import { addUser, admin, fieldScenario, signIn, userClient, type FieldScenario } from './support'

const api = /127\.0\.0\.1:\d+\/(rest|auth)\//
const rdoPath = (s: FieldScenario) => `/org/${s.orgId}/obras/${s.projectId}/rdo`

async function login(email: string, password: string) {
  const client = createClient(process.env.E2E_SUPABASE_URL!, process.env.E2E_ANON_KEY!, { auth: { persistSession: false } })
  const { error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw error
  return client
}

async function openDraft(page: Page, scenario: FieldScenario) {
  await page.goto(rdoPath(scenario))
  await page.getByLabel('Clima · Manhã').selectOption('sun')
  await page.getByLabel('Clima · Tarde').selectOption('rain')
  await page.getByRole('button', { name: 'Adicionar função' }).click()
  await page.getByLabel('Função', { exact: true }).fill('Equipe DEMONSTRATIVA')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText('Rascunho salvo.', { exact: true })).toBeVisible()
  // O aviso aparece antes da releitura obrigatória (refreshAfterWrite) terminar. Se a rede cair nesse meio-tempo,
  // o RDO fica bloqueado até atualizar online (comportamento intencional). Espera o formulário ser liberado.
  await expect(page.getByLabel('Pessoas', { exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Salvar rascunho' })).toBeEnabled()
}

async function saveOffline(page: Page, quantity = 4) {
  await page.getByLabel('Pessoas', { exact: true }).fill(String(quantity))
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText(/Rascunho salvo neste aparelho/)).toBeVisible()
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
}

test('rascunho de RDO reabre com o efetivo local e sincroniza a revisão uma vez', async ({ context, page }) => {
  const scenario = await fieldScenario()
  await signIn(context, scenario)
  await openDraft(page, scenario)
  await context.setOffline(true)
  await saveOffline(page, 3)
  await saveOffline(page)
  await page.close()

  await context.setOffline(false)
  const reopened = await context.newPage()
  await reopened.route(api, (route) => route.abort('internetdisconnected'))
  await reopened.goto(rdoPath(scenario))
  await expect(reopened.getByLabel('Pessoas', { exact: true })).toHaveValue('4', { timeout: 25000 })
  await expect(reopened.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
  await reopened.getByRole('link', { name: 'Voltar à obra' }).click()
  await expect(reopened.getByLabel('Pessoas', { exact: true })).toBeHidden()
  await reopened.unroute(api)
  await reopened.evaluate("window.dispatchEvent(new Event('online'))")
  await expect(reopened.getByTestId('sync-indicator')).toContainText('Tudo enviado')
  const client = await login(scenario.email, scenario.password)
  const { data, error } = await client.from('daily_reports').select('revision, daily_report_entries(quantity)')
    .eq('project_id', scenario.projectId).single()
  expect(error).toBeNull()
  expect(data?.revision).toBe(2)
  expect(data?.daily_report_entries).toEqual([{ quantity: 4 }])

  // Volta pela SPA, com a tela já carregada no navegador e sem rede para consultar o Supabase.
  await context.setOffline(true)
  await reopened.evaluate('history.back()')
  await expect(reopened).toHaveURL(rdoPath(scenario))
  await expect(reopened.getByText(/Você pode salvar o rascunho neste aparelho/)).toBeVisible()
  await expect(reopened.getByLabel('Pessoas', { exact: true })).toHaveValue('4')
})

test('RDO fechado enquanto o aparelho editava rejeita a fila e orienta adendo', async ({ context, page }) => {
  const scenario = await fieldScenario()
  await signIn(context, scenario)
  await openDraft(page, scenario)
  await context.setOffline(true)
  await saveOffline(page)

  const email = `engenharia-${scenario.userId}@teste.local`
  const password = `Teste-${scenario.userId}`
  const db = admin()
  const { data: auth, error: userError } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (userError) throw userError
  const { error: memberError } = await db.from('organization_members').insert({ organization_id: scenario.orgId,
    profile_id: auth.user.id, role: 'engineer', created_by: scenario.userId })
  if (memberError) throw memberError
  const engineer = await login(email, password)
  const { data: rdo, error: readError } = await engineer.from('daily_reports').select('id, revision')
    .eq('project_id', scenario.projectId).single()
  if (readError) throw readError
  const { error: closeError } = await engineer.rpc('close_daily_report', { p_report: rdo.id, p_revision: rdo.revision })
  if (closeError) throw closeError

  await context.setOffline(false)
  await expect(page.getByRole('heading', { name: 'RDO fechado' })).toBeVisible()
  await expect(page.getByLabel('Pessoas', { exact: true })).toHaveValue('2')
  const local = page.getByRole('region', { name: 'Dados locais do envio recusado' })
  await expect(local).toContainText('Copie os dados locais para encaminhar ao responsável pelo adendo.')
  await expect(local).toContainText('Equipe DEMONSTRATIVA · Própria · 4 pessoa(s)')
  await expect(local.getByRole('button', { name: 'Descartar dados locais' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Salvar rascunho' })).toBeHidden()
})

test('envio recusado recuperado e não salvo continua recuperável depois de recarregar', async ({ context, page }) => {
  const scenario = await fieldScenario()
  await signIn(context, scenario)
  await openDraft(page, scenario)
  await context.setOffline(true)
  await saveOffline(page)

  // Outra pessoa salva o mesmo RDO: o envio deste aparelho será recusado.
  const engineer = await userClient(await addUser(scenario, 'engineer'))
  const { data: rdo, error: readError } = await engineer.from('daily_reports').select('id, revision, report_date')
    .eq('project_id', scenario.projectId).single()
  if (readError) throw readError
  const { error } = await engineer.rpc('save_daily_report_draft', {
    p_org: scenario.orgId, p_project: scenario.projectId, p_report: rdo.id, p_date: rdo.report_date,
    p_revision: rdo.revision, p_morning: 'sun', p_afternoon: 'cloud', p_workable_morning: true,
    p_workable_afternoon: true,
    p_workforce: [{ id: randomUUID(), role_name: 'Equipe DEMONSTRATIVA', own_or_third: 'own', quantity: 5 }],
  })
  if (error) throw error

  // Recarregar com o formulário alterado dispara o aviso do navegador.
  page.on('dialog', (dialog) => dialog.accept())
  await context.setOffline(false)
  const recover = page.getByRole('button', { name: 'Recuperar para revisar' })
  const people = page.getByLabel('Pessoas', { exact: true })
  await recover.click()
  await expect(people).toHaveValue('4')
  await page.reload()
  await expect(people).toHaveValue('5')
  await recover.click()
  await expect(people).toHaveValue('4')
})
