import { expect, test } from '@playwright/test'
import { addAdmin, admin, fieldScenario, signIn, type FieldScenario } from './support'

const collaboratorName = 'Colaborador DEMONSTRATIVO'
const noAccess = 'O acesso a esta empresa está suspenso ou foi encerrado.'

/** Empresa com uma administradora e um colaborador (o usuário do cenário de campo, com nome na lista). */
async function team(): Promise<{ collaborator: FieldScenario; boss: FieldScenario }> {
  const collaborator = await fieldScenario()
  const { error } = await admin().from('profiles').update({ full_name: collaboratorName }).eq('id', collaborator.userId)
  if (error) throw error
  return { collaborator, boss: await addAdmin(collaborator, 'Administradora') }
}

const statusOf = async (s: FieldScenario) => {
  const { data, error } = await admin().from('organization_members').select('status')
    .eq('organization_id', s.orgId).eq('profile_id', s.userId).single()
  if (error) throw error
  return data.status
}

test('administradora retira um colaborador, que deixa de abrir a empresa', async ({ browser }) => {
  const { collaborator, boss } = await team()
  const bossContext = await browser.newContext()
  await signIn(bossContext, boss)
  const page = await bossContext.newPage()
  await page.goto(`/org/${boss.orgId}/membros`)

  await page.getByRole('button', { name: `Retirar: ${collaboratorName}` }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('perde o acesso à empresa agora')
  await expect(dialog).toContainText('novo convite')
  await dialog.getByRole('button', { name: 'Retirar da empresa' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'removido da empresa' })).toBeVisible()
  expect(await statusOf(collaborator)).toBe('revoked')
  await expect(page.getByRole('button', { name: `Retirar: ${collaboratorName}` })).toHaveCount(0)

  const collaboratorContext = await browser.newContext()
  await signIn(collaboratorContext, collaborator)
  const other = await collaboratorContext.newPage()
  await other.goto(`/org/${collaborator.orgId}`)
  await expect(other.getByRole('alert').filter({ hasText: noAccess })).toBeVisible()
  await bossContext.close()
  await collaboratorContext.close()
})

test('administradora reativa uma pessoa suspensa, que volta a abrir a empresa', async ({ browser }) => {
  const { collaborator, boss } = await team()
  const { error } = await admin().from('organization_members').update({ status: 'suspended' })
    .eq('organization_id', collaborator.orgId).eq('profile_id', collaborator.userId)
  if (error) throw error

  const bossContext = await browser.newContext()
  await signIn(bossContext, boss)
  const page = await bossContext.newPage()
  await page.goto(`/org/${boss.orgId}/membros`)
  await page.getByRole('button', { name: `Reativar: ${collaboratorName}` }).click()
  await expect(page.getByRole('status').filter({ hasText: 'reativado' })).toBeVisible()
  expect(await statusOf(collaborator)).toBe('active')

  const collaboratorContext = await browser.newContext()
  await signIn(collaboratorContext, collaborator)
  const other = await collaboratorContext.newPage()
  await other.goto(`/org/${collaborator.orgId}`)
  await expect(other.getByText('Carregando a empresa…')).toHaveCount(0)
  await expect(other.getByText(noAccess)).toHaveCount(0)
  await bossContext.close()
  await collaboratorContext.close()
})
