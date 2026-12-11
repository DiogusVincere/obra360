// PWA-01 A1, A4 e A9: manifest, service worker ativo, nada de API/URL assinada em cache e callback na rede.
import { expect, test } from '@playwright/test'
import { fieldScenario, signIn } from './support'
import { cacheUrls, PWA_URL, waitForControlled } from './pwa-support'

test.use({ baseURL: PWA_URL })

test('A1: manifest completo e service worker ativo com escopo /', async ({ page }) => {
  await page.goto('/')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  expect(href).toBe('/manifest.webmanifest')
  const res = await page.request.get('/manifest.webmanifest')
  expect(res.ok()).toBe(true)
  const manifest = await res.json()
  expect(manifest.name).toBe('Obra360')
  expect(manifest.display).toBe('standalone')
  expect(manifest.lang).toBe('pt-BR')
  expect(manifest.start_url).toBe('/')
  const icons = manifest.icons as { sizes: string; purpose?: string }[]
  expect(icons.some((i) => i.sizes === '192x192')).toBe(true)
  expect(icons.some((i) => i.sizes === '512x512' && !i.purpose)).toBe(true)
  expect(icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true)

  const sw = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    return { scope: reg.scope, state: reg.active?.state }
  })
  expect(sw.scope).toBe(`${PWA_URL}/`)
  await waitForControlled(page)
  expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state)).toBe('activated')
})

test('A4: nenhuma API, storage ou URL assinada entra no Cache Storage', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto('/')
  await waitForControlled(page)
  // Navega logado pela obra e pela EAP para gerar leituras na API (e fotos, se houver).
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}`)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()

  const urls = await cacheUrls(page)
  expect(urls.length).toBeGreaterThan(0)
  const supabaseHost = new URL(process.env.E2E_SUPABASE_URL as string).host
  for (const u of urls) {
    expect(new URL(u).origin, u).toBe(PWA_URL)
    expect(u).not.toContain(supabaseHost)
    expect(u).not.toMatch(/token=|\/storage\/v1\/|\/rest\/v1\/|\/auth\/v1\//)
  }
})

test('A9: /auth/callback fica fora do navigateFallback e vai à rede', async ({ context, page }) => {
  // O service worker gerado declara a exclusão.
  const swText = await (await page.request.get('/sw.js')).text()
  expect(swText).toMatch(/denylist:\[[^\]]*\/\^\\\/auth\\\/callback\//)

  await page.goto('/')
  await waitForControlled(page)
  // Se o fallback servisse index.html, esta resposta de rede nunca apareceria.
  await context.route('**/auth/callback**', (route) => route.fulfill({
    status: 200, contentType: 'text/html', body: '<!doctype html><title>callback</title><p id="rede">veio da rede</p>',
  }))
  await page.goto('/auth/callback')
  await expect(page.locator('#rede')).toHaveText('veio da rede')
})

test('A10: o service worker não devolve index.html para auth/callback, storage, functions, rest e auth/v1', async ({ page }) => {
  const res = await page.request.get('/sw.js')
  expect(res.ok()).toBe(true)
  const sw = await res.text()
  for (const path of ['auth\\/callback', 'storage\\/', 'functions\\/', 'rest\\/', 'auth\\/v1\\/']) {
    expect(sw, path).toContain(`^\\/${path}`)
  }
})
