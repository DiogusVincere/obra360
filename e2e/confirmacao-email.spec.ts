// Senha não usada é removida na confirmação do e-mail. Roda com a confirmação ligada (passo próprio no ci.yml).
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { authStorageKey, emailCode, magicLink, requestLink } from './support'

test.skip(process.env.E2E_CONFIRMACAO !== '1', 'roda no passo próprio do CI')

test('login por link', async ({ page }) => {
  const api = createClient(process.env.E2E_SUPABASE_URL as string, process.env.E2E_ANON_KEY as string,
    { auth: { persistSession: false } })
  const email = `confirma-${randomUUID().slice(0, 8)}@teste.local`
  const password = `Teste-${randomUUID()}`

  const created = await api.auth.signUp({ email, password })
  expect(created.error).toBeNull()
  expect(created.data.session).toBeNull()

  // magicLink aceita 2 s de folga: separa as duas mensagens.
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

test('confirmação por mensagem', async () => {
  const api = createClient(process.env.E2E_SUPABASE_URL as string, process.env.E2E_ANON_KEY as string,
    { auth: { persistSession: false } })
  const email = `mensagem-${randomUUID().slice(0, 8)}@teste.local`
  const password = `Teste-${randomUUID()}`
  const since = Date.now()
  expect((await api.auth.signUp({ email, password })).error).toBeNull()

  const confirmed = await fetch(await magicLink(email, since), { redirect: 'manual' })
  expect(confirmed.headers.get('location') ?? '').toContain('access_token=')

  const later = await api.auth.signInWithPassword({ email, password })
  expect(later.error?.code).toBe('invalid_credentials')
})

test('confirmação pelo código na tela também remove a senha', async ({ page }) => {
  const api = createClient(process.env.E2E_SUPABASE_URL as string, process.env.E2E_ANON_KEY as string,
    { auth: { persistSession: false } })
  const email = `codigo-${randomUUID().slice(0, 8)}@teste.local`
  const password = `Teste-${randomUUID()}`
  expect((await api.auth.signUp({ email, password })).error).toBeNull()

  await page.waitForTimeout(3000)
  await page.goto('/entrar')
  const since = Date.now()
  await requestLink(page, email)
  await page.getByLabel('Código do e-mail').fill(await emailCode(email, since))
  await page.getByRole('button', { name: 'Entrar com o código' }).click()
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key) ?? '', authStorageKey())).toContain(email)

  const later = await api.auth.signInWithPassword({ email, password })
  expect(later.error?.code).toBe('invalid_credentials')
})
