// DEPLOY-01 (ADR-0007): o build de produção servido com dist/_headers (como no Cloudflare) funciona sem nenhuma
// violação de CSP em login, EAP, foto do serviço, RDO e portal do cliente.
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { addUser, fieldScenario, signIn } from '../support'

type Violation = { directive: string; blocked: string; source: string }

/** Registra violações de CSP (evento do navegador e aviso no console) desde o carregamento da página. */
async function watchCsp(context: BrowserContext) {
  await context.addInitScript(() => {
    const list: Violation[] = []
    ;(window as unknown as { __csp: Violation[] }).__csp = list
    document.addEventListener('securitypolicyviolation', (e) => {
      list.push({ directive: e.violatedDirective, blocked: e.blockedURI, source: `${e.sourceFile}:${e.lineNumber}` })
    })
  })
  const consoleViolations: string[] = []
  context.on('console', (msg) => { if (/Content Security Policy/i.test(msg.text())) consoleViolations.push(msg.text()) })
  return consoleViolations
}
const violations = (page: Page) => page.evaluate(() => (window as unknown as { __csp: Violation[] }).__csp)

/** JPEG DEMONSTRATIVO gerado no navegador. */
async function demoJpeg(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 900
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
    ctx.fillStyle = '#5b7f95'
    ctx.fillRect(0, 0, 1200, 900)
    ctx.fillStyle = '#fff'
    ctx.font = '90px sans-serif'
    ctx.fillText('DEMONSTRATIVO', 120, 480)
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1] as string
  })
  return { name: 'csp.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') }
}

test('cabeçalhos de segurança e cache vêm do _headers gerado no build', async ({ page }) => {
  const supabase = new URL(process.env.E2E_SUPABASE_URL as string).origin
  const html = await page.goto('/entrar')
  const h = html?.headers() ?? {}
  expect(h['content-security-policy']).toContain(`connect-src 'self' ${supabase}`)
  expect(h['content-security-policy']).toContain(`img-src 'self' blob: data: ${supabase}`)
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(h['content-security-policy']).not.toContain('unsafe-inline')
  expect(h['content-security-policy']).not.toContain('{{')
  expect(h['strict-transport-security']).toContain('max-age=31536000')
  expect(h['x-content-type-options']).toBe('nosniff')
  expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin')
  expect(h['permissions-policy']).toContain('camera=(self)')
  expect(h['cache-control']).toBe('no-cache')
  const asset = await page.evaluate(() => (document.querySelector('script[type=module]') as HTMLScriptElement).src)
  const res = await page.request.get(asset)
  expect(res.headers()['cache-control']).toBe('public, max-age=31536000, immutable')

  // Rota do app aberta direto (link, F5): HTML com 200 pela reescrita do _redirects.
  const deep = await page.request.get('/org/x/obras/y/eap')
  expect(deep.status()).toBe(200)
  expect(deep.headers()['content-type']).toContain('text/html')
  // Chunk ausente (ex.: de um deploy anterior): 404, nunca o index.html com 200 e cache imutável.
  const missing = await page.request.get('/assets/nao-existe-abc123.js')
  expect(missing.status()).toBe(404)
  expect(missing.headers()['content-type'] ?? '').not.toContain('text/html')
  expect(missing.headers()['cache-control'] ?? '').not.toContain('immutable')
})

test('sem violação de CSP (sem unsafe-inline): login, EAP, foto do serviço, RDO e todas as abas do portal', async ({ browser, baseURL }) => {
  const s = await fieldScenario()
  const client = await addUser(s, 'client')

  // Login (sem sessão).
  const anon = await browser.newContext({ baseURL })
  const anonConsole = await watchCsp(anon)
  const login = await anon.newPage()
  await login.goto('/entrar')
  await expect(login.getByRole('button', { name: /link|entrar/i }).first()).toBeVisible()
  expect(await violations(login), 'login').toEqual([])
  // Retorno do link mágico: código inválido faz a troca no Supabase (connect-src) e mostra o erro, sem violação.
  await login.goto('/auth/callback?code=codigo-invalido-DEMONSTRATIVO')
  await expect(login.getByRole('alert')).toContainText('Link inválido ou expirado')
  expect(await violations(login), 'retorno do link mágico').toEqual([])
  expect(anonConsole, 'login (console)').toEqual([])
  await anon.close()

  // Equipe de campo: EAP, foto do serviço (envio, miniatura do Storage e prévia local blob:) e RDO.
  const field = await browser.newContext({ baseURL })
  const fieldConsole = await watchCsp(field)
  await signIn(field, s)
  const page = await field.newPage()
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await page.getByTestId(`foto-rapida-${s.nodeId}`).setInputFiles(await demoJpeg(page))
  await expect(page.getByText('Foto enviada.')).toBeVisible({ timeout: 30_000 })
  // Miniatura do Storage carregada de fato (naturalWidth > 0), não só "terminou" (complete também vale para erro).
  await expect.poll(() => page.getByRole('region', { name: 'Fotos do serviço' }).locator('img').first()
    .evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0)), { timeout: 30_000 }).toBeGreaterThan(0)
  expect(await violations(page), 'EAP e foto').toEqual([])

  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await page.getByRole('button', { name: 'Adicionar função' }).click()
  await page.getByLabel('Função', { exact: true }).fill('Equipe DEMONSTRATIVA')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText('Rascunho salvo.', { exact: true })).toBeVisible()
  expect(await violations(page), 'RDO').toEqual([])
  expect(fieldConsole, 'campo (console)').toEqual([])
  await field.close()

  // Portal do cliente: lista e resumo da obra.
  const portal = await browser.newContext({ baseURL })
  const portalConsole = await watchCsp(portal)
  await signIn(portal, client)
  const p = await portal.newPage()
  await p.goto('/portal/obras')
  await expect(p.getByText(/DEMONSTRATIVO/).first()).toBeVisible()
  await p.goto(`/portal/obras/${s.projectId}`)
  await expect(p.getByRole('heading', { level: 1 })).toBeVisible()
  // Demais abas do portal (sem 'unsafe-inline' na CSP, todo estilo precisa vir de classe ou do Vue via CSSOM).
  for (const tab of ['etapas', 'fotos', 'atualizacoes', 'documentos']) {
    await p.goto(`/portal/obras/${s.projectId}/${tab}`)
    await expect(p.getByRole('heading', { level: 1 })).toBeVisible()
  }
  expect(await violations(p), 'portal').toEqual([])
  expect(portalConsole, 'portal (console)').toEqual([])
  await portal.close()
})
