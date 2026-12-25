// Uso em celular no canteiro (360x640): o resultado de salvar fica à vista, mesmo com o botão no fim de uma tela longa.
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import { fieldScenario, signIn } from './support'

/**
 * A faixa do resultado está à vista e por cima: no centro do texto, quem aparece é ela mesma (não outra faixa nem o
 * cabeçalho), e com a página rolada até o fim ela gruda logo abaixo do cabeçalho.
 */
async function resultOnTop(page: Page, text: Locator, testInfo: TestInfo, name: string) {
  await expect(text).toBeInViewport()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const onTop = await text.evaluate((el) => {
    const band = el.closest('.action-result') ?? el
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return !!hit && band.contains(hit)
  })
  expect(onTop).toBe(true)
  const header = await page.locator('.topbar').boundingBox()
  const band = await text.locator('xpath=ancestor-or-self::*[contains(concat(" ", normalize-space(@class), " "), " action-result ")][1]').boundingBox()
  expect(header).not.toBeNull()
  expect(band).not.toBeNull()
  expect(Math.abs(band!.y - (header!.y + header!.height))).toBeLessThanOrEqual(2)
  await testInfo.attach(name, { body: await page.screenshot(), contentType: 'image/png' })
}

async function openWbs(page: Page) {
  const s = await fieldScenario()
  await signIn(page.context(), s)
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
}

async function saveProgress(page: Page, value: string) {
  await page.getByLabel(/Percentual executado/).first().fill(value)
  await page.getByRole('button', { name: /Salvar progresso/i }).click()
}

test('EAP: "Progresso salvo." fica na tela depois de salvar no celular', async ({ page }, testInfo) => {
  await openWbs(page)
  await saveProgress(page, '40')
  await resultOnTop(page, page.getByText('Progresso salvo.'), testInfo, 'eap-progresso-salvo.png')
})

test('EAP: erro de percentual inválido com o aviso anterior na tela fica por cima', async ({ page }, testInfo) => {
  await openWbs(page)
  await saveProgress(page, '40')
  await expect(page.getByText('Progresso salvo.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Salvar progresso/i })).toBeEnabled()
  await saveProgress(page, 'abc')
  await resultOnTop(page, page.getByText('Informe um número (use vírgula ou ponto para decimais).'), testInfo,
    'eap-erro-percentual.png')
})

test('RDO: "Rascunho salvo." fica na tela depois de salvar no celular', async ({ page }, testInfo) => {
  const s = await fieldScenario()
  await signIn(page.context(), s)
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await page.getByRole('button', { name: 'Adicionar função' }).click()
  await page.getByLabel('Função', { exact: true }).fill('Equipe DEMONSTRATIVA')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await resultOnTop(page, page.getByText('Rascunho salvo.', { exact: true }), testInfo, 'rdo-rascunho-salvo.png')
})
