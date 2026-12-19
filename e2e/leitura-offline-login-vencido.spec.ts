// Decisão do produto (ADR-0003): sem rede e com o login vencido, o app mostra a cópia do aparelho só para leitura.
import { expect, test, type Page } from '@playwright/test'
import { authStorageKey, emailCode, fieldScenario, loginSession, signIn } from './support'
import { PWA_URL, waitForControlled } from './pwa-support'

const MAILPIT = process.env.E2E_MAILPIT_URL ?? 'http://127.0.0.1:54324'

type MailpitSummary = { ID: string; Created: string; To: { Address: string }[] }

/** Link mágico mais recente enviado a `email` depois de `since` (ignora mensagens antigas e de outros destinatários). */
async function magicLink(email: string, since: number): Promise<string> {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    const list = await res.json() as { messages?: MailpitSummary[] }
    const fresh = (list.messages ?? [])
      .filter((m) => m.To.some((t) => t.Address.toLowerCase() === email.toLowerCase()) && Date.parse(m.Created) >= since - 2000)
      .sort((x, y) => Date.parse(y.Created) - Date.parse(x.Created))
    const latest = fresh[0]
    if (latest) {
      const msg = await (await fetch(`${MAILPIT}/api/v1/message/${latest.ID}`)).json() as { Text: string }
      const url = msg.Text.match(/https?:\/\/\S+verify\S+/)?.[0]
      if (url) return url.replace(/[)\]>]+$/, '')
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`link mágico não chegou para ${email}`)
}

async function requestLink(page: Page, email: string) {
  await page.getByLabel('E-mail').fill(email)
  await page.getByRole('button', { name: 'Enviar link de acesso' }).click()
  await expect(page.getByText(/link/i).first()).toBeVisible()
}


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
/** Só as chamadas à API caem; o navegador continua dizendo `onLine === true` (rede "ligada" sem alcance). */
const cutApiOnly = async (page: Page) => { for (const g of API) await page.route(g, (r) => r.abort('internetdisconnected')) }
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

test('OFFLINE-03: sem rede e login vencido, a tela inicial leva à EAP só leitura', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(1)

  await expireStoredSession(page)
  await cutNetwork(page)
  await page.goto('/')
  await expect(page.getByRole('status').filter({ hasText: FAIXA })).toBeVisible()
  await page.getByRole('link', { name: /^EAP \(serviços da obra\)/ }).click()
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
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
  test.setTimeout(240_000)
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
  await expect(page.getByRole('status').filter({ hasText: FAIXA })).toHaveCount(0, { timeout: 150_000 })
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
  await expect(page.getByText('Carregando RDO…')).toHaveCount(0)
  // Trocar de dia é leitura: o dia sem cópia avisa, e o dia guardado volta a abrir.
  const day = page.getByLabel('Data do RDO')
  const saved = await day.inputValue()
  await day.fill('2020-01-02')
  await page.getByRole('button', { name: 'Abrir dia' }).click()
  await expect(page.getByText(/Este dia não está salvo neste aparelho/)).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Clima · Manhã' })).toHaveCount(0)
  await day.fill(saved)
  await page.getByRole('button', { name: 'Abrir dia' }).click()
  await expect(page.getByRole('combobox', { name: 'Clima · Manhã' })).toBeDisabled()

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

test('rede ligada sem alcance (onLine true) e JWT vencido de verdade: espera o servidor e abre a cópia só para leitura', async ({ context, page }) => {
  test.setTimeout(120_000)
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)
  await expireStoredSession(page)
  await cutApiOnly(page)
  await page.reload()
  // A faixa aparece logo (3 s de verificação), sem esperar os ~25 s do supabase-js; depois vira o aviso definitivo.
  await expect(page.getByRole('status').filter({ hasText: /Verificando conexão/ })).toBeVisible({ timeout: 5000 })
  await expect(page.getByRole('status').filter({ hasText: FAIXA })).toBeVisible({ timeout: 60_000 })
  await expect(page).toHaveURL(new RegExp(`/org/${s.orgId}/obras/${s.projectId}/eap$`))
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Tirar foto de Alvenaria DEMONSTRATIVO' })).toBeDisabled()
})

test('editar só o expires_at (JWT ainda válido) não abre a cópia: vai a /entrar', async ({ context, page }) => {
  test.setTimeout(120_000)
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token')) as string
    const saved = JSON.parse(localStorage.getItem(key) as string)
    localStorage.setItem(key, JSON.stringify({ ...saved, expires_at: Math.floor(Date.now() / 1000) - 60 }))
  })
  await cutApiOnly(page)
  await page.reload()
  await expect(page).toHaveURL(/\/entrar$/, { timeout: 60_000 })
  await expect(page.getByRole('status').filter({ hasText: FAIXA })).toHaveCount(0)
})

test('login real pelo link de acesso (PKCE no navegador): vencida a sessão e sem rede, abre a cópia só para leitura', async ({ page }) => {
  test.setTimeout(150_000)
  const s = await fieldScenario()
  const since = Date.now()
  await page.goto('/entrar')
  await requestLink(page, s.email)
  await page.goto(await magicLink(s.email, since))
  await expect(page).not.toHaveURL(/\/entrar|\/auth\/callback/)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)
  await expireStoredSession(page)
  await cutApiOnly(page)
  await page.reload()
  await expect(page.getByRole('status').filter({ hasText: /Verificando conexão|Sem conexão e com o login vencido/ })).toBeVisible({ timeout: 5000 })
  await expect(page.getByRole('status').filter({ hasText: FAIXA })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('status').filter({ hasText: s.email })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/org/${s.orgId}/obras/${s.projectId}/eap$`))
})

test('Sair durante a verificação de conexão é imediato e limpa o aparelho', async ({ context, page }) => {
  test.setTimeout(90_000)
  const s = await fieldScenario()
  await signInOnce(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)
  await expireStoredSession(page)
  await cutApiOnly(page)
  await page.reload()
  await expect(page.getByRole('status').filter({ hasText: /Verificando conexão/ })).toBeVisible({ timeout: 5000 })
  const t0 = Date.now()
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page).toHaveURL(/\/entrar/, { timeout: 5000 })
  expect(Date.now() - t0).toBeLessThan(5000)
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith('-auth-token')))).toBe(false)
  await expect.poll(() => cacheCount(page)).toBe(0)
})

test('código em /entrar com a cópia só para leitura aberta pelo service worker: volta ao destino e libera a gravação', async ({ context, page }) => {
  const s = await fieldScenario()
  const eap = `/org/${s.orgId}/obras/${s.projectId}/eap`
  await signInOnce(context, s)
  await page.goto(PWA_URL + eap)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await waitForControlled(page)
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)

  await expireStoredSession(page)
  await cutApiOnly(page)
  await page.goto(`${PWA_URL}/entrar`)
  await expect(page.getByRole('status').filter({ hasText: /Verificando conexão|só para leitura/ })).toBeVisible()

  // A rede volta, menos a renovação da sessão antiga: só o código pode tirar a pessoa do modo.
  for (const g of API) await page.unroute(g)
  await page.route('**/auth/v1/token**', (r) => r.abort('internetdisconnected'))
  await page.evaluate(([path, email]) => {
    const now = Date.now()
    sessionStorage.setItem('obra360.postLoginNext', JSON.stringify({ path, email, at: now, exp: now + 600_000 }))
  }, [eap, s.email] as const)
  const since = Date.now()
  await requestLink(page, s.email)
  await page.getByLabel('Código do e-mail').fill(await emailCode(s.email, since))
  await page.getByRole('button', { name: 'Entrar com o código' }).click()

  await expect(page).toHaveURL(PWA_URL + eap)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await expect(page.getByRole('button', { name: /Salvar progresso/i })).toBeEnabled()
  await expect(page.getByText(/só para leitura/)).toHaveCount(0)
})
