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
  await page.goto(`/org/${base.orgId}/obras/${base.projectId}/avisos`)

  await page.getByLabel('Título').fill('Laje concluída DEMONSTRATIVO')
  await page.getByLabel('Texto ao cliente').fill('A concretagem da laje do térreo terminou hoje. Texto DEMONSTRATIVO.')
  await page.getByLabel('Guardar como rascunho').check()
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText('Rascunho salvo.')).toBeVisible()
  await expect(page.getByText('Rascunho', { exact: true })).toBeVisible()

  // Agendar, editar: a data agendada volta preenchida.
  await page.getByRole('button', { name: 'Editar' }).click()
  await page.getByLabel('Agendar').check()
  await page.getByLabel('Publicar em').fill('2030-01-15T09:30')
  await page.getByRole('button', { name: 'Agendar publicação' }).click()
  await expect(page.getByText('Aviso agendado.')).toBeVisible()
  await page.getByRole('button', { name: 'Editar' }).click()
  await expect(page.getByLabel('Publicar em')).toHaveValue('2030-01-15T09:30')
  await page.getByLabel('Publicar agora').check()
  await page.getByRole('button', { name: 'Publicar agora' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Publicar agora' }).click()
  await expect(page.getByText('Aviso publicado no portal.')).toBeVisible()
  await expect(page.getByText('Publicado no portal', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Editar' })).toHaveCount(0)

  // Rascunho criado por engano pode ser arquivado sem ir ao portal.
  await page.getByLabel('Título').fill('Rascunho errado DEMONSTRATIVO')
  await page.getByLabel('Texto ao cliente').fill('Texto de teste DEMONSTRATIVO.')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText('Rascunho salvo.')).toBeVisible()
  await page.getByRole('listitem').filter({ hasText: 'Rascunho errado' }).getByRole('button', { name: 'Arquivar' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Arquivar aviso' }).click()
  await expect(page.getByText('Aviso arquivado. Ele não será publicado.')).toBeVisible()

  const client = await browser.newContext()
  await signIn(client, cli)
  const portal = await client.newPage()
  await portal.goto(`/portal/obras/${base.projectId}/atualizacoes`)
  // O portal carrega obra e linha do tempo antes de mostrar; prazo maior para máquina carregada.
  await expect(portal.getByText('Laje concluída DEMONSTRATIVO')).toBeVisible({ timeout: 20_000 })

  await page.getByRole('listitem').filter({ hasText: 'Laje concluída' }).getByRole('button', { name: 'Arquivar' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Arquivar aviso' }).click()
  await expect(page.getByText('Aviso arquivado. Ele não aparece mais no portal.')).toBeVisible()
  await portal.reload()
  // O título aparece antes de a linha do tempo carregar: só o estado vazio prova que a lista veio sem o aviso.
  await expect(portal.getByText('Nenhuma atualização foi publicada nesta obra até o momento.')).toBeVisible({ timeout: 20_000 })
  await expect(portal.getByText('Laje concluída DEMONSTRATIVO')).toHaveCount(0)
})
