// US-27: concluir serviço que exige inspeção o envia para inspeção (online e offline). Dados DEMONSTRATIVOS.
import { expect, test, type Browser, type Page } from '@playwright/test'
import { addUser, admin, fieldScenario, signIn, type FieldScenario } from './support'

/** Obra com serviço em andamento que exige inspeção, colaborador autorizado e engenheiro que valida. */
async function inspectionScenario() {
  const field = await fieldScenario()
  const db = admin()
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await db.from('wbs_nodes').update({ requires_inspection: true, op_status: 'in_progress', percent: 50 }).eq('id', field.nodeId))
  const engineer = await addUser(field, 'engineer')
  check(await db.from('organization_members').update({ can_validate: true })
    .eq('organization_id', field.orgId).eq('profile_id', engineer.userId))
  return { field, engineer }
}

async function openService(page: Page, s: FieldScenario) {
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
}

const finishButton = (page: Page) => page.getByRole('button', { name: 'Finalizar execução e enviar para inspeção' })

/** Colaborador não reabre: confirma antes de finalizar. */
async function finish(page: Page) {
  await finishButton(page).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Depois disso, só o engenheiro pode reabrir.')
  await dialog.getByRole('button', { name: 'Finalizar e enviar' }).click()
}

/** O engenheiro abre a Qualidade da obra em outro contexto de navegador. */
async function engineerSeesAwaiting(browser: Browser, engineer: FieldScenario) {
  const context = await browser.newContext()
  try {
    await signIn(context, engineer)
    const page = await context.newPage()
    await page.goto(`/org/${engineer.orgId}/obras/${engineer.projectId}/qualidade`)
    await expect(page.getByText('Aguardando inspeção')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('Alvenaria DEMONSTRATIVO').first()).toBeVisible()
  } finally { await context.close() }
}

test('colaborador conclui serviço que exige inspeção e o engenheiro o vê aguardando inspeção', async ({ browser, context, page }) => {
  const { field, engineer } = await inspectionScenario()
  await signIn(context, field)
  await openService(page, field)

  await finish(page)
  await expect(page.getByText('Execução finalizada e enviada para inspeção.')).toBeVisible()

  const { data, error } = await admin().from('wbs_nodes').select('op_status, quality_status').eq('id', field.nodeId).single()
  expect(error).toBeNull()
  expect(data).toEqual({ op_status: 'finished', quality_status: 'awaiting_inspection' })
  await engineerSeesAwaiting(browser, engineer)
})

test('cancelar a confirmação não finaliza o serviço', async ({ context, page }) => {
  const { field } = await inspectionScenario()
  await signIn(context, field)
  await openService(page, field)
  await finishButton(page).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByRole('alertdialog')).toBeHidden()
  await expect(finishButton(page)).toBeFocused()
  const { data } = await admin().from('wbs_nodes').select('op_status').eq('id', field.nodeId).single()
  expect(data?.op_status).toBe('in_progress')
})

test('concluir sem rede fica pendente e entra na lista de inspeção ao sincronizar', async ({ browser, context, page }) => {
  const { field, engineer } = await inspectionScenario()
  await signIn(context, field)
  await openService(page, field)
  // A releitura da EAP precisa terminar antes de ficar offline: o botão só aparece com o serviço carregado e a tela livre.
  await expect(finishButton(page)).toBeEnabled()
  await expect(page.getByTestId('sync-indicator')).toBeHidden()

  await context.setOffline(true)
  await finish(page)
  await expect(page.getByText(/A finalização ficou guardada neste aparelho/)).toBeVisible()
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
  // Offline a tela não afirma o destino do serviço.
  await expect(page.getByText('Execução finalizada e enviada para inspeção.')).toBeHidden()

  await context.setOffline(false)
  await page.evaluate("window.dispatchEvent(new Event('online'))")
  await expect(page.getByTestId('sync-indicator')).toContainText('Tudo enviado')

  const { data, error } = await admin().from('wbs_nodes').select('op_status, quality_status').eq('id', field.nodeId).single()
  expect(error).toBeNull()
  expect(data).toEqual({ op_status: 'finished', quality_status: 'awaiting_inspection' })
  await engineerSeesAwaiting(browser, engineer)
})
