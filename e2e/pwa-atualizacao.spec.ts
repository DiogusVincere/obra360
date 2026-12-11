// PWA-01 A5 e A6: nova versão sob controle da pessoa. O "build N+1" é simulado devolvendo o /sw.js original
// com um trecho a mais (o navegador vê bytes diferentes e instala um service worker novo).
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { fieldScenario, signIn } from './support'
import { PWA_URL, waitForControlled } from './pwa-support'

test.use({ baseURL: PWA_URL })

const VERSAO = `self.addEventListener('message',(e)=>{if(e.data==='versao')e.source.postMessage('N+1')});`

async function publishNewVersion(context: BrowserContext, page: Page) {
  await context.route('**/sw.js', async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, body: `${await res.text()}\n${VERSAO}\n` })
  })
  await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update() })
}

/** "N+1" se o service worker que controla a página é o novo; "N" caso contrário. */
function controllerVersion(page: Page): Promise<string> {
  return page.evaluate(() => new Promise<string>((resolve) => {
    const timer = setTimeout(() => resolve('N'), 1500)
    navigator.serviceWorker.addEventListener('message', (e) => { clearTimeout(timer); resolve(String(e.data)) }, { once: true })
    navigator.serviceWorker.controller?.postMessage('versao')
  }))
}

async function setProgress(page: Page, value: string) {
  await page.getByLabel(/Percentual executado/).first().fill(value)
  await page.getByRole('button', { name: /Salvar progresso/i }).click()
}

test('A5: sem pendências, Atualizar recarrega já na versão nova', async ({ context, page }) => {
  await page.goto('/')
  await waitForControlled(page)
  expect(await controllerVersion(page)).toBe('N')

  await publishNewVersion(context, page)
  await expect(page.getByRole('status').filter({ hasText: 'Nova versão disponível' })).toBeVisible()
  // A versão N segue em uso até a pessoa tocar.
  expect(await controllerVersion(page)).toBe('N')

  await page.getByRole('button', { name: 'Atualizar' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Nova versão disponível' })).toBeHidden()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await expect.poll(() => controllerVersion(page)).toBe('N+1')
})

test('A6: com 2 itens na fila pede confirmação; cancelar não muda, confirmar atualiza e a fila fica com 2', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await setProgress(page, '30')
  await expect(page.getByText('Progresso salvo.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Salvar progresso/i })).toBeEnabled()
  await waitForControlled(page)

  await context.setOffline(true)
  await setProgress(page, '50')
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
  await setProgress(page, '70')
  await expect(page.getByTestId('sync-indicator')).toContainText('2 itens salvos no aparelho')

  // A nova versão é buscada com a rede do servidor local, não com a internet: libera só o /sw.js.
  await context.setOffline(false)
  await page.route(/127\.0\.0\.1:\d+\/(rest|auth)\//, (route) => route.abort('internetdisconnected'))
  await publishNewVersion(context, page)
  const banner = page.getByRole('status').filter({ hasText: 'Nova versão disponível' })
  await expect(banner).toBeVisible()

  const messages: string[] = []
  page.once('dialog', (d) => { messages.push(d.message()); void d.dismiss() })
  await page.getByRole('button', { name: 'Atualizar' }).click()
  await expect.poll(() => messages.length).toBe(1)
  expect(messages[0]).toContain('2 itens')
  await expect(banner).toBeVisible()
  expect(await controllerVersion(page)).toBe('N')

  page.once('dialog', (d) => { void d.accept() })
  await page.getByRole('button', { name: 'Atualizar' }).click()
  await expect.poll(() => controllerVersion(page), { timeout: 15_000 }).toBe('N+1')
  await expect(page.getByTestId('sync-indicator')).toContainText('2 itens salvos no aparelho')
})
