// Decisão do produto (ADR-0003): sem rede e com o login vencido, o app mostra a cópia do aparelho só para leitura.
import { expect, test, type Page } from '@playwright/test'
import { authStorageKey, fieldScenario, loginSession, signIn } from './support'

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

// Aparelho sem rede de verdade: as chamadas à API caem e o navegador diz `onLine === false` (também depois de recarregar).
const cutNetwork = async (page: Page) => {
  for (const g of API) await page.route(g, (r) => r.abort('internetdisconnected'))
  await page.context().addInitScript(() => {
    if (sessionStorage.getItem('e2e-offline') === '1') Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true })
  })
  await page.evaluate(() => { sessionStorage.setItem('e2e-offline', '1'); Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }) })
}
const restoreNetwork = async (page: Page) => {
  for (const g of API) await page.unroute(g)
  await page.evaluate(() => { sessionStorage.removeItem('e2e-offline'); delete (navigator as unknown as { onLine?: boolean }).onLine })
}
/** Semeia a sessão só na primeira página da aba: depois de "Sair" ela não volta sozinha (o `signIn` reinjeta). */
async function signInOnce(context: Parameters<typeof signIn>[0], s: Parameters<typeof signIn>[1]) {
  const value = await loginSession(s)
  await context.addInitScript(([k, v]) => {
    if (!sessionStorage.getItem('e2e-seeded')) { sessionStorage.setItem('e2e-seeded', '1'); localStorage.setItem(k, v) }
  }, [authStorageKey(), value] as const)
}

/**
 * Vence a sessão guardada de verdade: reescreve o `exp`/`iat` do JWT (o app só decodifica, quem valida a assinatura é o
 * servidor, que offline nem é consultado) e deixa `expires_at` coerente. O refresh token segue o mesmo.
 */
const expireStoredSession = (page: Page, ageS = 60) => page.evaluate((age) => {
  const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token')) as string
  const saved = JSON.parse(localStorage.getItem(key) as string)
  const [h, p, sig] = (saved.access_token as string).split('.') as [string, string, string]
  const claims = JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/')))
  const exp = Math.floor(Date.now() / 1000) - age
  const payload = btoa(JSON.stringify({ ...claims, exp, iat: exp - 3600 })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  localStorage.setItem(key, JSON.stringify({ ...saved, access_token: `${h}.${payload}.${sig}`, expires_at: exp }))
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
  for (const g of API) await reopened.route(g, (r) => r.abort('internetdisconnected'))
  await fresh.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }))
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
  await signInOnce(context, s)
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
  // A sessão vencida saiu do aparelho e não voltou.
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith('-auth-token')))).toBe(false)
  await expect.poll(() => cacheCount(page)).toBe(0)
})
