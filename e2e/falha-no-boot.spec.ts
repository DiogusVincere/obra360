// Abertura que falha antes de o Vue montar (servidor de desenvolvimento): a tela troca por "Não foi possível abrir
// o app" com "Tentar de novo". O build de produção está em e2e/build/falha-no-boot-build.spec.ts.
import { expect, test } from '@playwright/test'

test('variável de ambiente ausente no boot: mostra a falha e "Tentar de novo" recarrega', async ({ page }) => {
  // Simula o build sem VITE_SUPABASE_URL: o main.ts lança o mesmo erro do config.
  let broken = true
  await page.route('**/src/main.ts*', (route) => broken
    ? route.fulfill({ contentType: 'text/javascript', body: "throw new Error('Variável de ambiente ausente: VITE_SUPABASE_URL')" })
    : route.continue())
  await page.goto('/entrar')
  const alert = page.getByRole('alert')
  await expect(alert.getByRole('heading', { level: 1 })).toHaveText('Não foi possível abrir o app.')
  await expect(alert).toContainText('Código: BOOT-CONFIG')
  await expect(alert).not.toContainText('VITE_SUPABASE_URL')
  broken = false
  await alert.getByRole('button', { name: 'Tentar de novo' }).click()
  await expect(page.getByRole('button', { name: 'Enviar link de acesso' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('código inicial que não baixa: mostra a falha', async ({ page }) => {
  await page.route('**/src/main.ts*', (route) => route.abort('internetdisconnected'))
  await page.goto('/entrar')
  await expect(page.getByRole('alert')).toContainText('Código: BOOT-DOWNLOAD')
})

test('chunk da rota inicial que não baixa depois do mount: uma recarga automática, depois a tela de falha; dados locais ficam', async ({ page }) => {
  let broken = true
  let loads = 0
  // Gravado uma vez, num arquivo estático da mesma origem: um init script recriaria o marcador a cada recarga.
  await page.goto('/boot-guard.css')
  await page.evaluate(() => localStorage.setItem('e2e-marcador', 'fila-intacta'))
  page.on('request', (r) => { if (r.isNavigationRequest()) loads++ })
  await page.route('**/features/auth/LoginView.vue*', (route) => broken ? route.abort('internetdisconnected') : route.continue())
  await page.goto('/entrar')
  const alert = page.getByRole('alert')
  await expect(alert.getByRole('heading', { level: 1 })).toHaveText('Não foi possível abrir o app.')
  await expect(alert).toContainText('Código: BOOT-DOWNLOAD')
  // Uma recarga automática (2 navegações no total), sem laço.
  await page.waitForTimeout(1500)
  expect(loads).toBe(2)
  expect(await page.evaluate(() => localStorage.getItem('e2e-marcador'))).toBe('fila-intacta')
  broken = false
  await alert.getByRole('button', { name: 'Tentar de novo' }).click()
  await expect(page.getByRole('button', { name: 'Enviar link de acesso' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('e2e-marcador'))).toBe('fila-intacta')
})
