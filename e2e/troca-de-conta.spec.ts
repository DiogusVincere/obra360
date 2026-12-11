// Aparelho compartilhado: outra pessoa assume a sessão enquanto a tela de A segue aberta (login em outra aba).
import { expect, test } from '@playwright/test'
import { authStorageKey, fieldScenario, loginSession, signIn } from './support'

test('outra conta assume a sessão na mesma aba: a tela de A é descartada e nenhum dado de A aparece', async ({ context, page }) => {
  const a = await fieldScenario()
  const b = await fieldScenario()
  await signIn(context, a)
  await page.goto(`/org/${a.orgId}/obras/${a.projectId}/eap`)
  await expect(page.getByText('Alvenaria DEMONSTRATIVO').first()).toBeVisible()

  // B entra em outra aba: a sessão guardada muda e esta aba, ao voltar ao primeiro plano, recebe o novo usuário.
  const sessionB = await loginSession(b)
  // O supabase-js avisa as outras abas do login pelo BroadcastChannel (nome = chave da sessão).
  await page.evaluate(([key, value]) => {
    localStorage.setItem(key as string, value as string)
    new BroadcastChannel(key as string).postMessage({ event: 'SIGNED_IN', session: JSON.parse(value as string) })
  }, [authStorageKey(), sessionB])

  await expect(page).not.toHaveURL(/\/eap/)
  await expect(page.getByText('Alvenaria DEMONSTRATIVO')).toHaveCount(0)
  await expect(page.getByText(a.email)).toHaveCount(0)
})

test('deslogado em rota protegida com query: vai a /entrar sem query nem token na URL', async ({ page }) => {
  await page.goto('/org/00000000-0000-4000-8000-000000000000/obras/00000000-0000-4000-8000-000000000001/eap?aba=x&token=segredo')
  await expect(page).toHaveURL(/\/entrar$/)
  expect(page.url()).not.toContain('segredo')
})
