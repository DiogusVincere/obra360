// PWA-01 A2 e A3: o app abre sem rede depois do primeiro acesso e carrega chunk de rota nunca visitada.
import { expect, test, type Page } from '@playwright/test'
import { fieldScenario, signIn } from './support'
import { PWA_URL, waitForControlled } from './pwa-support'

test.use({ baseURL: PWA_URL })

async function setProgress(page: Page, value: string) {
  await page.getByLabel(/Percentual executado/).first().fill(value)
  await page.getByRole('button', { name: /Salvar progresso/i }).click()
}

test('A2: reabre sem rede com a mesma contagem de pendentes e a EAP do aparelho', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  const eap = `/org/${s.orgId}/obras/${s.projectId}/eap`

  await page.goto(eap)
  // Antes de abrir o serviço: esperar o controle pode recarregar a página.
  await waitForControlled(page)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await setProgress(page, '40')
  await expect(page.getByText('Progresso salvo.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Salvar progresso/i })).toBeEnabled()

  await context.setOffline(true)
  await setProgress(page, '60')
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')

  // Fecha a aba e abre outra, ainda sem rede: o shell vem do precache.
  await page.close()
  const home = await context.newPage()
  await home.goto('/')
  await expect(home.getByRole('link', { name: 'Obra360' })).toBeVisible()
  await expect(home.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')

  await home.goto(eap)
  await expect(home.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
  await expect(home.getByText(/Mostrando a EAP salva no aparelho/)).toBeVisible()
})

test('A3: rota de RDO nunca visitada carrega sem rede (chunk do precache)', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await waitForControlled(page)

  const chunkErrors: string[] = []
  page.on('pageerror', (e) => chunkErrors.push(e.message))
  await context.setOffline(true)
  // Navegação dentro da SPA: o import() do chunk do RDO sai do precache.
  await page.evaluate((path) => {
    history.pushState({}, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, `/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await expect(page.getByRole('link', { name: 'Voltar à obra' })).toBeVisible()
  expect(chunkErrors.filter((m) => /dynamically imported|Failed to fetch/i.test(m))).toEqual([])

  // Abertura direta (nova navegação) da mesma rota também funciona.
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await expect(page.getByRole('link', { name: 'Voltar à obra' })).toBeVisible()
})
