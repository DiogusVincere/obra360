// Senha não usada sai na confirmação do e-mail; o app entra só por link.
// Precisa da confirmação de e-mail LIGADA, como em produção; o CI liga num passo à parte (ci.yml).
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { authStorageKey, magicLink, requestLink } from './support'

test.skip(process.env.E2E_CONFIRMACAO !== '1', 'roda só com a confirmação de e-mail ligada')

test('credencial anterior à confirmação não vale depois do login pelo link', async ({ page }) => {
  const api = createClient(process.env.E2E_SUPABASE_URL as string, process.env.E2E_ANON_KEY as string,
    { auth: { persistSession: false } })
  const email = `confirma-${randomUUID().slice(0, 8)}@teste.local`
  const password = `Teste-${randomUUID()}`

  const created = await api.auth.signUp({ email, password })
  expect(created.error).toBeNull()
  // Sem sessão: prova que a confirmação está ligada neste ambiente.
  expect(created.data.session).toBeNull()

  // O e-mail do cadastro acima não pode ser confundido com o do login (magicLink aceita 2 s de folga).
  await page.waitForTimeout(3000)
  await page.goto('/entrar')
  const since = Date.now()
  await requestLink(page, email)
  await page.goto(await magicLink(email, since))
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key) ?? '', authStorageKey())).toContain(email)

  const later = await api.auth.signInWithPassword({ email, password })
  expect(later.data.session).toBeNull()
  expect(later.error?.code).toBe('invalid_credentials')
})

test('senha não usada é removida na confirmação por mensagem', async () => {
  const api = createClient(process.env.E2E_SUPABASE_URL as string, process.env.E2E_ANON_KEY as string,
    { auth: { persistSession: false } })
  const email = `mensagem-${randomUUID().slice(0, 8)}@teste.local`
  const password = `Teste-${randomUUID()}`
  const since = Date.now()
  expect((await api.auth.signUp({ email, password })).error).toBeNull()

  const confirmed = await fetch(await magicLink(email, since), { redirect: 'manual' })
  expect(confirmed.headers.get('location') ?? '').toContain('access_token=')

  const later = await api.auth.signInWithPassword({ email, password })
  // Controle do CI (sem a migração 20261230000100): prova que o teste enxerga a diferença.
  if (process.env.E2E_SEM_GATILHO === '1') expect(later.error).toBeNull()
  else expect(later.error?.code).toBe('invalid_credentials')
})
