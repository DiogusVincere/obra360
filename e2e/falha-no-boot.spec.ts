// Abertura que falha antes de o Vue montar: a tela troca por "Não foi possível abrir o app" com "Tentar de novo".
import { expect, test } from '@playwright/test'

test('variável de ambiente ausente no boot: mostra a falha e "Tentar de novo" recarrega', async ({ page }) => {
  // Simula o build sem VITE_SUPABASE_URL: o main.ts lança o mesmo erro do config.
  let broken = true
  await page.route('**/src/main.ts*', (route) => broken
    ? route.fulfill({ contentType: 'text/javascript', body: "throw new Error('Variável de ambiente ausente: VITE_SUPABASE_URL')" })
    : route.continue())
  await page.goto('/entrar')
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Não foi possível abrir o app.')
  await expect(alert).toContainText('Detalhe: Variável de ambiente ausente: VITE_SUPABASE_URL')
  broken = false
  await alert.getByRole('button', { name: 'Tentar de novo' }).click()
  await expect(page.getByRole('button', { name: 'Enviar link de acesso' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('código inicial que não baixa: mostra a falha', async ({ page }) => {
  await page.route('**/src/main.ts*', (route) => route.abort('internetdisconnected'))
  await page.goto('/entrar')
  await expect(page.getByRole('alert')).toContainText('Não foi possível abrir o app.')
  await expect(page.getByRole('alert')).toContainText('não foi possível baixar')
})
