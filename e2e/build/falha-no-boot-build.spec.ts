// Tela de falha na abertura no BUILD de produção (vite preview), com uma CSP estrita como a do _headers do DEPLOY-01
// (sem 'unsafe-inline' em lugar nenhum): chunk /assets/*.js que não baixa mostra a falha; boot lento não.
import { expect, test, type Page } from '@playwright/test'

const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; "
  + "connect-src 'self' http://127.0.0.1:54321; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"

/** Serve o HTML com a CSP e registra violações. */
async function withCsp(page: Page) {
  await page.route((url) => url.hostname === 'localhost' && !url.pathname.includes('.'), async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': CSP } })
  })
  const violations: string[] = []
  page.on('console', (msg) => { if (/Content Security Policy/i.test(msg.text())) violations.push(msg.text()) })
  return violations
}

test('build: o chunk de entrada não baixa → falha com código, sem violação de CSP; "Tentar de novo" abre', async ({ page }) => {
  const violations = await withCsp(page)
  let broken = true
  await page.route(/\/assets\/index-[^/]+\.js$/, (route) => broken ? route.abort('internetdisconnected') : route.continue())
  await page.goto('/entrar')
  const alert = page.getByRole('alert')
  await expect(alert.getByRole('heading', { level: 1 })).toHaveText('Não foi possível abrir o app.')
  await expect(alert).toContainText('Código: BOOT-DOWNLOAD')
  // Estilo das classes de /boot-guard.css aplicado (fundo explícito, área de toque de 44 px).
  await expect(alert.getByRole('button', { name: 'Tentar de novo' })).toHaveCSS('min-height', '44px')
  broken = false
  await alert.getByRole('button', { name: 'Tentar de novo' }).click()
  await expect(page.getByRole('button', { name: 'Enviar link de acesso' })).toBeVisible()
  expect(violations).toEqual([])
})

test('build: um chunk compartilhado (modulepreload) não baixa → falha', async ({ page }) => {
  await withCsp(page)
  await page.route(/\/assets\/(?!index-)[^/]+\.js$/, (route) => route.abort('internetdisconnected'))
  await page.goto('/entrar')
  await expect(page.getByRole('alert')).toContainText('Código: BOOT-DOWNLOAD')
})

test('build: boot lento (entrada atrasada 4 s) não mostra falha', async ({ page }) => {
  const violations = await withCsp(page)
  await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4_000))
    await route.continue()
  })
  await page.goto('/entrar')
  await expect(page.getByRole('button', { name: 'Enviar link de acesso' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(violations).toEqual([])
})

test('build: o chunk da rota inicial não baixa depois do mount → falha, sem violação de CSP', async ({ page }) => {
  const violations = await withCsp(page)
  await page.route(/\/assets\/LoginView-[^/]+\.js$/, (route) => route.abort('internetdisconnected'))
  await page.goto('/entrar')
  await expect(page.getByRole('alert')).toContainText('Código: BOOT-DOWNLOAD')
  expect(violations).toEqual([])
})

test('build: o código da fila offline não baixa → o app abre mesmo assim, sem a tela de falha', async ({ page }) => {
  await withCsp(page)
  await page.route(/\/assets\/boot-[^/]+\.js$/, (route) => route.abort('internetdisconnected'))
  await page.goto('/entrar')
  await expect(page.getByRole('button', { name: 'Enviar link de acesso' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('build: o código da fila offline fica pendurado → o app abre no limite de 8 s, sem a tela de falha', async ({ page }) => {
  await withCsp(page)
  await page.route(/\/assets\/boot-[^/]+\.js$/, () => new Promise<void>(() => undefined))
  await page.goto('/entrar', { waitUntil: 'commit' })
  await expect(page.getByRole('button', { name: 'Enviar link de acesso' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('build: fila pendurada e chunk da primeira rota que não baixa → falha, e o app não monta por cima', async ({ page }) => {
  await withCsp(page)
  await page.route(/\/assets\/boot-[^/]+\.js$/, () => new Promise<void>(() => undefined))
  await page.route(/\/assets\/LoginView-[^/]+\.js$/, (route) => route.abort('internetdisconnected'))
  await page.goto('/entrar', { waitUntil: 'commit' })
  await expect(page.getByRole('alert')).toContainText('Código: BOOT-DOWNLOAD')
  // Passado o limite da fila (8 s), a tela de falha continua.
  await page.waitForTimeout(9_000)
  await expect(page.getByRole('alert')).toContainText('Código: BOOT-DOWNLOAD')
})
