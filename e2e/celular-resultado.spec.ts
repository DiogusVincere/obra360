// Uso em celular no canteiro (360x640): o resultado de salvar fica à vista, mesmo com o botão no fim de uma tela longa.
import { expect, test } from '@playwright/test'
import { fieldScenario, signIn } from './support'

test('EAP: "Progresso salvo." fica na tela depois de salvar no celular', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await page.getByLabel(/Percentual executado/).first().fill('40')
  await page.getByRole('button', { name: /Salvar progresso/i }).click()
  await expect(page.getByText('Progresso salvo.')).toBeInViewport()
  // O cabeçalho continua por cima: a faixa do resultado não o cobre.
  await expect(page.locator('.topbar')).toBeInViewport()
})

test('RDO: "Rascunho salvo." fica na tela depois de salvar no celular', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await page.getByRole('button', { name: 'Adicionar função' }).click()
  await page.getByLabel('Função', { exact: true }).fill('Equipe DEMONSTRATIVA')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText('Rascunho salvo.', { exact: true })).toBeInViewport()
  await expect(page.locator('.topbar')).toBeInViewport()
})
