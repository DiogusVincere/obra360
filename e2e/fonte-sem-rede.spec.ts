// PERF-02b: a fonte da equipe é opcional. Se ela não baixar, a tela abre com a fonte do sistema, sem erro solto.
import { expect, test } from '@playwright/test'

test('fonte da equipe que não baixa não quebra a tela nem deixa erro não tratado', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const failed = page.waitForEvent('requestfailed', (request) => request.url().includes('/shared/ui/fonts.css'))
  await page.route('**/shared/ui/fonts.css*', (route) => route.abort('internetdisconnected'))
  await page.goto('/entrar')
  await failed
  await expect(page.getByRole('button', { name: 'Enviar link de acesso' })).toBeVisible()
  expect(errors).toEqual([])
})
