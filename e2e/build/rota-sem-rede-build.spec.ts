// Build de produção: tocar sem rede em uma tela cujo código ainda não baixou não pode derrubar a tela aberta.
import { expect, test } from '@playwright/test'
import { fieldScenario, signIn } from '../support'

test('build: rota que não baixa sem rede mantém o RDO e o texto digitado, com aviso; com rede, a tela abre', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  const rdo = `/org/${s.orgId}/obras/${s.projectId}/rdo`
  await page.goto(rdo)
  const note = page.getByLabel('Ocorrências')
  await note.fill('Chuva parou a concretagem (DEMONSTRATIVO)')
  // O app pergunta antes de sair com texto não salvo (unsavedGuard.ts): a pessoa confirma, e a tela não baixa.
  page.on('dialog', (dialog) => dialog.accept())
  let loads = 0
  page.on('request', (r) => { if (r.isNavigationRequest()) loads++ })

  await context.setOffline(true)
  const profile = page.getByRole('link', { name: 'Meu perfil' })
  const notice = page.getByRole('alert').filter({ hasText: 'Sem internet para abrir a outra tela' })
  // Duas vezes: a repetição também não recarrega nem desmonta o app.
  for (let i = 0; i < 2; i++) {
    await profile.click()
    await expect(notice).toBeVisible()
    await expect(note).toHaveValue('Chuva parou a concretagem (DEMONSTRATIVO)')
  }
  await expect(page).toHaveURL(new RegExp(`${rdo}$`))
  expect(loads).toBe(0)

  // A rede volta: o aviso muda sozinho, e o mesmo toque abre a tela sem recarregar.
  await context.setOffline(false)
  await expect(page.getByRole('button', { name: 'Recarregar a página' })).toBeVisible()
  await expect(note).toHaveValue('Chuva parou a concretagem (DEMONSTRATIVO)')
  await profile.click()
  await expect(page).toHaveURL(/\/perfil$/)
  await expect(page.getByText('abrir a outra tela')).toHaveCount(0)
  expect(loads).toBe(0)
})
