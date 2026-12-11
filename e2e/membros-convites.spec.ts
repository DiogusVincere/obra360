import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { addUser, admin, fieldScenario, signIn, type FieldScenario } from './support'

const serviceName = 'Alvenaria DEMONSTRATIVO'

async function adminScenario(): Promise<FieldScenario> {
  const scenario = await fieldScenario()
  const { error } = await admin().from('organization_members').update({ role: 'admin' })
    .eq('organization_id', scenario.orgId).eq('profile_id', scenario.userId)
  if (error) throw error
  return scenario
}

/** Conta DEMONSTRATIVA sem vínculo: a entrada na empresa acontece pelo convite. */
async function createInvitee(scenario: FieldScenario): Promise<FieldScenario> {
  const email = `convite-demonstrativo-${randomUUID()}@teste.local`
  const password = `Teste-${randomUUID()}`
  const { data, error } = await admin().auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  return { ...scenario, userId: data.user.id, email, password }
}

async function generateInvite(page: Page, email: string, role: 'engineer' | 'collaborator') {
  const form = page.getByRole('region', { name: 'Convidar pessoa' })
  await form.getByLabel('E-mail').fill(email)
  await form.getByLabel('Papel').selectOption(role)
  if (role === 'engineer') {
    await expect(form.getByRole('checkbox', { name: 'Pode validar serviços' })).toBeChecked()
  }
  await form.getByRole('button', { name: 'Gerar link de convite' }).click()

  const link = form.getByRole('textbox', { name: 'Link do convite' })
  const notice = form.getByRole('status').filter({ has: page.getByRole('textbox', { name: 'Link do convite' }) })
  await expect(link).toHaveValue(/^https?:\/\/[^/]+\/convite\/[^/]+$/)
  await expect(notice).toContainText(/vale 72 horas \(até \d{2}\/\d{2}\/\d{4},? \d{2}:\d{2}\)/)
  await expect(notice.getByRole('button', { name: 'Copiar link', exact: true })).toBeVisible()
  return link.inputValue()
}

async function acceptInvite(page: Page, link: string, fullName: string, orgId: string, checkShortName = false) {
  await page.goto(link)
  await page.getByRole('checkbox', { name: 'Li e aceito: Termos de uso' }).check()
  await page.getByRole('checkbox', { name: 'Li e aceito: Política de privacidade' }).check()

  const name = page.getByLabel('Nome completo')
  const accept = page.getByRole('button', { name: 'Aceitar convite' })
  if (checkShortName) {
    await name.fill('A')
    await expect(accept).toBeDisabled()
  }
  await name.fill(fullName)
  await expect(accept).toBeEnabled()
  await accept.click()
  await expect(page).toHaveURL(new URL(`/org/${orgId}`, link).href)
}

test('convite de engenheiro mantém a permissão padrão e registra o nome no aceite', async ({ browser, context, page }) => {
  const scenario = await adminScenario()
  const invitee = await createInvitee(scenario)
  const fullName = 'Engenheira DEMONSTRATIVO'
  const membersPath = `/org/${scenario.orgId}/membros`
  await signIn(context, scenario)
  await page.goto(membersPath)
  const link = await generateInvite(page, invitee.email, 'engineer')

  const guest = await browser.newContext()
  try {
    await signIn(guest, invitee)
    await acceptInvite(await guest.newPage(), link, fullName, scenario.orgId, true)
  } finally {
    await guest.close()
  }

  await page.reload()
  const row = page.getByRole('region', { name: 'Pessoas' }).getByRole('listitem').filter({ hasText: fullName })
  await expect(row).toBeVisible()
  await expect(row).toContainText(fullName)
  await expect(row).not.toContainText('Nome não informado')
  await expect(row.getByRole('checkbox', { name: `Pode validar serviços: ${fullName}` })).toBeChecked()
})

test('colaborador atribuído vê progresso e foto no celular até o admin revogar a permissão', async ({ browser, context, page }) => {
  const scenario = await adminScenario()
  const invitee = await createInvitee(scenario)
  const fullName = 'Colaborador DEMONSTRATIVO'
  const orgPath = `/org/${scenario.orgId}`
  const projectPath = `${orgPath}/obras/${scenario.projectId}`
  await signIn(context, scenario)
  await page.goto(`${orgPath}/membros`)
  const link = await generateInvite(page, invitee.email, 'collaborator')

  const mobile = await browser.newContext({ viewport: { width: 375, height: 812 } })
  try {
    await signIn(mobile, invitee)
    const fieldPage = await mobile.newPage()
    await acceptInvite(fieldPage, link, fullName, scenario.orgId)

    await page.goto(projectPath)
    await page.getByLabel('Colaborador a atribuir').selectOption({ label: fullName })
    await page.getByRole('button', { name: 'Atribuir colaborador' }).click()
    const row = page.getByRole('listitem').filter({ hasText: fullName })
    const permission = row.getByRole('checkbox', { name: 'Pode lançar progresso e fotos' })
    await expect(permission).toBeChecked()

    await fieldPage.goto(new URL(`${projectPath}/eap`, link).href)
    const service = fieldPage.getByRole('button', { name: serviceName, exact: true })
    // Painel no item (#41 0162a8f): a região tem o nome do serviço (aria-labelledby no título do painel).
    const details = fieldPage.getByRole('region', { name: serviceName })
    const progress = details.getByLabel('Percentual executado (%)')
    const photo = details.getByRole('button', { name: 'Tirar foto', exact: true })
    await service.click()
    await expect(progress).toBeVisible()
    await expect(photo).toBeVisible()

    await permission.uncheck()
    await expect(permission).toBeEnabled()
    await expect(permission).not.toBeChecked()

    await fieldPage.reload()
    await service.click()
    await expect(details.getByRole('heading', { name: serviceName })).toBeVisible()
    await expect(progress).toHaveCount(0)
  } finally {
    await mobile.close()
  }
})

test('engenheiro salva o registro CREA em Meu perfil', async ({ context, page }) => {
  const engineer = await addUser(await fieldScenario(), 'engineer')
  await signIn(context, engineer)
  await page.goto(`/org/${engineer.orgId}`)
  await page.getByRole('link', { name: 'Meu perfil' }).click()

  const council = page.getByLabel('Conselho profissional')
  const registration = page.getByLabel('Número do registro')
  const state = page.getByLabel('UF do registro')
  await page.getByLabel('Nome completo').fill('Engenheiro DEMONSTRATIVO')
  await council.selectOption('CREA')
  await registration.fill('DEMONSTRATIVO-123456')
  await state.selectOption('SP')
  await page.getByRole('button', { name: 'Salvar perfil' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Perfil salvo.' })).toBeVisible()

  await page.reload()
  await expect(council).toHaveValue('CREA')
  await expect(registration).toHaveValue('DEMONSTRATIVO-123456')
  await expect(state).toHaveValue('SP')
})
