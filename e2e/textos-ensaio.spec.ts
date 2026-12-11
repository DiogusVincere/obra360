import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { addUser, admin, fieldScenario, signIn, userClient } from './support'

test('portal explica o percentual com serviços internos no resumo e em Etapas', async ({ context, page }) => {
  const scenario = await fieldScenario()
  const engineer = await addUser(scenario, 'engineer')
  const client = await addUser(scenario, 'client')
  const db = admin()
  const groupId = randomUUID()
  const groupName = 'Infraestrutura DEMONSTRATIVO'
  const wbs = { organization_id: scenario.orgId, project_id: scenario.projectId, created_by: engineer.userId }
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }

  check(await db.from('wbs_nodes').insert({ ...wbs, id: groupId, kind: 'group', name: groupName,
    weight: 1, visible_to_client: true }))
  check(await db.from('wbs_nodes').update({ parent_id: groupId, position: 1, weight: 1,
    requires_inspection: false, visible_to_client: true }).eq('id', scenario.nodeId))
  check(await db.from('wbs_nodes').insert({ ...wbs, parent_id: groupId, kind: 'service', position: 2,
    name: 'Serviço interno DEMONSTRATIVO', weight: 1, measurement_method: 'percent', visible_to_client: false }))

  const publisher = await userClient(engineer)
  check(await publisher.rpc('update_service_progress', { p_node: scenario.nodeId, p_percent: 100 }))
  check(await publisher.rpc('change_service_status', { p_node: scenario.nodeId, p_to: 'finished' }))
  const snapshot = await publisher.rpc('take_progress_snapshot', { p_project: scenario.projectId, p_kind: 'manual' })
  if (snapshot.error) throw snapshot.error
  check(await publisher.rpc('publish_progress_snapshot', { p_snapshot: snapshot.data }))

  const width = 375
  const noteText = 'Inclui serviços ainda não publicados'
  await page.setViewportSize({ width, height: 812 })
  await signIn(context, client)
  await page.goto(`/portal/obras/${scenario.projectId}`)

  const summary = page.getByRole('region', { name: 'Resumo das etapas' })
  await expect(summary.getByText(groupName, { exact: true })).toBeVisible()
  const note = summary.getByText(noteText, { exact: true })
  await expect(note).toBeVisible()
  await expect(note).toHaveAttribute('id', /\S+/)
  await expect(summary.getByText('50%', { exact: true })).toHaveAttribute('aria-describedby', await note.getAttribute('id') ?? '')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)

  await page.getByRole('link', { name: 'Etapas', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Etapas da obra' })).toBeVisible()
  await expect(page.getByRole('button', { name: new RegExp(groupName) })
    .getByText(noteText, { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
})

test('Qualidade orienta o colaborador de campo sobre o envio para inspeção', async ({ browser, context, page, baseURL }) => {
  const field = await fieldScenario()
  const engineer = await addUser(field, 'engineer')
  const { error } = await admin().from('organization_members').update({ can_validate: true })
    .eq('organization_id', field.orgId).eq('profile_id', engineer.userId)
  if (error) throw error

  const path = `/org/${field.orgId}/obras/${field.projectId}/qualidade`
  const guidance = /Finalizar execução e enviar para inspeção/
  await signIn(context, field)
  await page.goto(path)
  await expect(page.getByRole('heading', { name: 'Serviços com inspeção' })).toBeVisible()
  await expect(page.getByText(guidance)).toBeVisible()

  const engineerContext = await browser.newContext({ baseURL })
  try {
    await signIn(engineerContext, engineer)
    const engineerPage = await engineerContext.newPage()
    await engineerPage.goto(path)
    await expect(engineerPage.getByRole('link', { name: 'Modelos de FVS da empresa' })).toBeVisible()
    await expect(engineerPage.getByText(guidance)).toHaveCount(0)
  } finally {
    await engineerContext.close()
  }
})

test('RDO retira o aviso de rascunho no aparelho após sincronizar', async ({ context, page }) => {
  const scenario = await fieldScenario()
  await signIn(context, scenario)
  await page.goto(`/org/${scenario.orgId}/obras/${scenario.projectId}/rdo`)
  await page.getByLabel('Clima · Manhã').selectOption('sun')
  await page.getByLabel('Clima · Tarde').selectOption('rain')
  await page.getByRole('button', { name: 'Adicionar função' }).click()
  await page.getByLabel('Função', { exact: true }).fill('Equipe DEMONSTRATIVA')
  const people = page.getByLabel('Pessoas', { exact: true })
  await people.fill('2')
  const save = page.getByRole('button', { name: 'Salvar rascunho' })
  await save.click()
  await expect(page.getByRole('status').filter({ hasText: /^Rascunho salvo\.$/ })).toBeVisible()
  // O botão volta a habilitar depois da releitura em rede que sucede a gravação.
  await expect(save).toBeEnabled()

  await context.setOffline(true)
  await people.fill('4')
  await save.click()
  const notice = page.getByRole('status').filter({ hasText: 'Rascunho salvo neste aparelho' })
  await expect(notice).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '1 item salvo no aparelho' })).toBeVisible()

  await context.setOffline(false)
  await expect(page.getByRole('status').filter({ hasText: 'Tudo enviado' })).toBeVisible()
  await expect(notice).toHaveCount(0)
})
