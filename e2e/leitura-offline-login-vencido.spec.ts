// Decisão do produto (ADR-0003): sem rede e com o login vencido, o app mostra a cópia do aparelho só para leitura.
import { expect, test, type Page } from '@playwright/test'
import { fieldScenario, signIn } from './support'

const FAIXA = 'Sem conexão e com o login vencido. Você está vendo a cópia deste aparelho, só para leitura. Conecte-se e entre de novo para registrar.'
const API = ['**/rest/v1/**', '**/auth/v1/**', '**/storage/v1/**', '**/functions/v1/**']

const cacheCount = (page: Page) => page.evaluate(() => new Promise<number>((resolve, reject) => {
  const open = indexedDB.open('obra360-offline')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const db = open.result
    if (!db.objectStoreNames.contains('cache')) { db.close(); resolve(0); return }
    const req = db.transaction('cache').objectStore('cache').count()
    req.onsuccess = () => { db.close(); resolve(req.result) }
    req.onerror = () => reject(req.error)
  }
}))

const cutNetwork = async (page: Page) => { for (const g of API) await page.route(g, (r) => r.abort('internetdisconnected')) }
const restoreNetwork = async (page: Page) => { for (const g of API) await page.unroute(g) }

/** Vence o access token guardado (expires_at no passado); o refresh não chega ao servidor. */
const expireStoredSession = (page: Page, ageS = 60) => page.evaluate((age) => {
  const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token')) as string
  const saved = JSON.parse(localStorage.getItem(key) as string)
  localStorage.setItem(key, JSON.stringify({ ...saved, expires_at: Math.floor(Date.now() / 1000) - age }))
}, ageS)

test('sem rede e login vencido: EAP só leitura, faixa e Foto desabilitado', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)

  await expireStoredSession(page)
  await cutNetwork(page)
  await page.reload()

  await expect(page).toHaveURL(new RegExp(`/org/${s.orgId}/obras/${s.projectId}/eap$`))
  await expect(page.getByRole('status').filter({ hasText: FAIXA })).toBeVisible()
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Tirar foto de Alvenaria DEMONSTRATIVO' })).toBeDisabled()
  await expect(page.getByRole('button', { name: /Salvar progresso/i })).toBeDisabled()
})

test('logout explícito sem rede: nada da cópia fica visível, nem ao recarregar', async ({ browser, context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)

  await cutNetwork(page)
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page).toHaveURL(/\/entrar/)
  await expect.poll(() => cacheCount(page)).toBe(0)

  // O script de login do teste reescreve a sessão a cada página: reabre num contexto novo sem a sessão (logout explícito = nenhuma sessão guardada) e com o IndexedDB que ficou.
  const state = await context.storageState({ indexedDB: true })
  expect(JSON.stringify(state.origins)).toContain('"records":[]')
  for (const o of state.origins) o.localStorage = o.localStorage.filter((e) => !e.name.endsWith('-auth-token'))
  const fresh = await browser.newContext({ storageState: state })
  const reopened = await fresh.newPage()
  await cutNetwork(reopened)
  await reopened.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(reopened).toHaveURL(/\/entrar$/)
  await expect(reopened.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toHaveCount(0)
  await expect(reopened.getByRole('status').filter({ hasText: FAIXA })).toHaveCount(0)
  await fresh.close()
})

test('rede de volta com o mesmo usuário: sai do modo só leitura sozinho', async ({ context, page }) => {
  test.setTimeout(180_000)
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)
  await expireStoredSession(page)
  await cutNetwork(page)
  await page.reload()
  await expect(page.getByRole('status').filter({ hasText: FAIXA })).toBeVisible()

  // Rede de volta: renova a sessão sozinho e sai do modo só leitura.
  await restoreNetwork(page)
  await page.evaluate("window.dispatchEvent(new Event('online'))")
  // O supabase-js guarda a falha da renovação por 60 s (cooldown): a volta ao normal pode levar até esse tempo.
  await expect(page.getByRole('status').filter({ hasText: FAIXA })).toHaveCount(0, { timeout: 100_000 })
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Tirar foto de Alvenaria DEMONSTRATIVO' })).toBeEnabled()
})

test('RDO e Qualidade no modo só leitura: cópia ou aviso claro, nunca carregando; Sair é imediato', async ({ context, page }) => {
  test.setTimeout(90_000)
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await expect(page.getByRole('button', { name: 'Salvar rascunho' })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)
  await expireStoredSession(page)
  await cutNetwork(page)
  await page.reload()

  await expect(page.getByRole('status').filter({ hasText: FAIXA })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: /Cópia de/ })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Clima · Manhã' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Abrir dia' })).toBeDisabled()
  await expect(page.getByText('Carregando RDO…')).toHaveCount(0)

  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/qualidade`)
  await expect(page.getByText(/não tem cópia neste aparelho/)).toBeVisible()
  await expect(page.getByText('Carregando qualidade…')).toHaveCount(0)

  const t0 = Date.now()
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page).toHaveURL(/\/entrar/, { timeout: 5000 })
  expect(Date.now() - t0).toBeLessThan(5000)
  await expect.poll(() => cacheCount(page)).toBe(0)
})
