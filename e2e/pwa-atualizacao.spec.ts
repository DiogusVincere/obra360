// PWA-01 A5 e A6: nova versão sob controle da pessoa. O "build N+1" é simulado trocando um caractere do
// /sw.js servido (o navegador vê bytes diferentes e instala um service worker novo, que fica esperando).
import { expect, test, type Page } from '@playwright/test'
import { fieldScenario, signIn } from './support'
import { checkForUpdate, hasWaitingWorker, publishNewServiceWorker, PWA_URL, waitForControlled } from './pwa-support'

test.use({ baseURL: PWA_URL })

let restore: (() => void) | undefined
test.afterEach(() => { restore?.(); restore = undefined })

async function setProgress(page: Page, value: string) {
  await page.getByLabel(/Percentual executado/).first().fill(value)
  await page.getByRole('button', { name: /Salvar progresso/i }).click()
}

test('A5: sem pendências, Atualizar recarrega já na versão nova', async ({ page }) => {
  await page.goto('/')
  await waitForControlled(page)
  expect(await hasWaitingWorker(page)).toBe(false)

  restore = publishNewServiceWorker()
  await checkForUpdate(page)
  await expect(page.getByRole('status').filter({ hasText: 'Nova versão disponível' })).toBeVisible()
  // A versão N segue em uso até a pessoa tocar: a N+1 fica esperando.
  expect(await hasWaitingWorker(page)).toBe(true)

  await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Nova versão disponível' })).toBeHidden()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await expect.poll(() => hasWaitingWorker(page)).toBe(false)
})

test('A6: com 2 itens na fila pede confirmação; cancelar não muda, confirmar atualiza e a fila fica com 2', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  // Antes de abrir o serviço: esperar o controle pode recarregar a página.
  await waitForControlled(page)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await setProgress(page, '30')
  await expect(page.getByText('Progresso salvo.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Salvar progresso/i })).toBeEnabled()

  await context.setOffline(true)
  await setProgress(page, '50')
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
  await setProgress(page, '70')
  await expect(page.getByTestId('sync-indicator')).toContainText('2 itens salvos no aparelho')

  // A nova versão é buscada com a rede do servidor local, não com a internet: libera só o /sw.js.
  // Bloqueia a API antes de voltar a rede: o evento online dispara o envio da fila na hora.
  await page.route(/127\.0\.0\.1:\d+\/(rest|auth)\//, (route) => route.abort('internetdisconnected'))
  await context.setOffline(false)
  restore = publishNewServiceWorker()
  await checkForUpdate(page)
  const banner = page.getByRole('status').filter({ hasText: 'Nova versão disponível' })
  await expect(banner).toBeVisible()

  await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
  const question = page.getByRole('alertdialog')
  await expect(question).toContainText('Há 2 itens ainda não enviados')
  await expect(page.getByRole('button', { name: 'Atualizar agora' })).toBeFocused()
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(question).toBeHidden()
  await expect(banner).toBeVisible()
  expect(await hasWaitingWorker(page)).toBe(true)

  await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
  await page.getByRole('button', { name: 'Atualizar agora' }).click()
  await expect.poll(() => hasWaitingWorker(page), { timeout: 15_000 }).toBe(false)
  await expect(page.getByTestId('sync-indicator')).toContainText('2 itens salvos no aparelho')
})
