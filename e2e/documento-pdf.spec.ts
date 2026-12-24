// PDF de documento da obra pela tela, contra a função project-pdf e o Storage locais (sem simular). Dados DEMONSTRATIVOS.
import { expect, test } from '@playwright/test'
import { addAdmin, admin, fieldScenario, signIn } from './support'

// Menor PDF que a função aceita: começa com %PDF- e termina com %%EOF.
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1')

test('documento enviado pela tela é gravado e baixado pelo link assinado', async ({ context, page }) => {
  const boss = await addAdmin(await fieldScenario())
  await signIn(context, boss)
  await page.goto(`/org/${boss.orgId}/obras/${boss.projectId}`)
  await page.getByLabel('Título').fill('Memorial DEMONSTRATIVO')
  await page.getByLabel('Arquivo PDF').setInputFiles({ name: 'memorial.pdf', mimeType: 'application/pdf', buffer: PDF })
  await page.getByRole('button', { name: 'Enviar PDF' }).click()
  await expect(page.getByRole('heading', { name: 'Memorial DEMONSTRATIVO' })).toBeVisible()
  const { data: versions } = await admin().from('document_versions').select('id').eq('project_id', boss.projectId)
  expect(versions).toHaveLength(1)

  // O app troca a página pelo link assinado do Storage (o navegador pode baixar em vez de abrir): lê o link e baixa por fora.
  const signed = page.waitForRequest((r) => r.url().includes('/storage/v1/object/sign/org-files/'))
  await page.getByRole('button', { name: 'Baixar versão 1' }).click()
  const response = await fetch((await signed).url())
  expect(response.status).toBe(200)
  expect(Buffer.from(await response.arrayBuffer()).equals(PDF)).toBe(true)
})
