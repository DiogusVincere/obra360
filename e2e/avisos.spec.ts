// G-02: a equipe publica aviso na linha do tempo e o cliente vê no portal; publicado só é arquivado (some do portal).
import { expect, test } from '@playwright/test'
import { addUser, fieldScenario, signIn } from './support'

test('engenheiro publica aviso, cliente vê no portal; arquivar retira do portal', async ({ browser }) => {
  const base = await fieldScenario()
  const eng = await addUser(base, 'engineer')
  const cli = await addUser(base, 'client')

  const staff = await browser.newContext()
  await signIn(staff, eng)
  const page = await staff.newPage()
  page.on('dialog', (d) => void d.accept())
  await page.goto(`/org/${base.orgId}/obras/${base.projectId}/avisos`)

  await page.getByLabel('Título').fill('Laje concluída DEMONSTRATIVO')
  await page.getByLabel('Texto ao cliente').fill('A concretagem da laje do térreo terminou hoje.')
  await page.getByLabel('Guardar como rascunho').check()
  await page.getByRole('button', { name: 'Salvar aviso' }).click()
  await expect(page.getByText('Rascunho salvo.')).toBeVisible()
  await expect(page.getByText('Rascunho', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Editar' }).click()
  await page.getByLabel('Publicar agora').check()
  await page.getByRole('button', { name: 'Salvar aviso' }).click()
  await expect(page.getByText('Aviso publicado no portal.')).toBeVisible()
  await expect(page.getByText('Publicada no portal')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Editar' })).toHaveCount(0)

  const client = await browser.newContext()
  await signIn(client, cli)
  const portal = await client.newPage()
  await portal.goto(`/portal/obras/${base.projectId}/atualizacoes`)
  await expect(portal.getByText('Laje concluída DEMONSTRATIVO')).toBeVisible()

  await page.getByRole('button', { name: 'Arquivar' }).click()
  await expect(page.getByText('Aviso arquivado. Ele não aparece mais no portal.')).toBeVisible()
  await portal.reload()
  await expect(portal.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(portal.getByText('Laje concluída DEMONSTRATIVO')).toHaveCount(0)
})
