// App instalado no iPhone: o link do e-mail abre em outro navegador, então a pessoa digita o código na própria tela.
import { expect, test } from '@playwright/test'
import { emailCode, fieldScenario, requestLink } from './support'

test('entra pelo código e volta à página de origem; código errado é explicado', async ({ page }) => {
  const s = await fieldScenario()
  const origin = `/org/${s.orgId}/obras/${s.projectId}/eap`
  await page.goto(origin)
  await expect(page).toHaveURL(/\/entrar$/)
  const since = Date.now()
  await requestLink(page, s.email)
  const code = await emailCode(s.email, since)
  // supabase/config.jsonc: código de 8 números (o painel de produção é conferido pelo deploy).
  expect(code).toHaveLength(8)
  // App descarregado enquanto a pessoa lia o e-mail: a tela recomeça e o código vale sem pedir outro envio.
  await page.reload()
  await page.getByRole('button', { name: 'Já tenho um código' }).click()
  await page.getByLabel('E-mail', { exact: true }).fill(s.email)
  const field = page.getByLabel('Código do e-mail')
  await field.fill(code === '00000000' ? '11111111' : '00000000')
  await page.getByRole('button', { name: 'Entrar com o código' }).click()
  await expect(page.getByRole('alert')).toContainText('Código errado ou vencido')
  await field.fill(code)
  await page.getByRole('button', { name: 'Entrar com o código' }).click()
  await expect(page).toHaveURL(new RegExp(`${origin}$`))
})
