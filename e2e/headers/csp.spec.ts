// DEPLOY-01 (ADR-0007): o build de produção servido com dist/_headers (como no Cloudflare) funciona sem nenhuma
// violação de CSP em login, EAP, foto do serviço, RDO e portal do cliente.
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { addUser, admin, fieldScenario, signIn } from '../support'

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
  expect(h['content-security-policy']).toContain(`img-src 'self' blob: ${supabase}`)
  expect(h['content-security-policy']).not.toContain('data:')
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(h['content-security-policy']).not.toContain('unsafe-inline')
  expect(h['content-security-policy']).not.toContain('{{')
  expect(h['strict-transport-security']).toContain('max-age=31536000')
  expect(h['x-content-type-options']).toBe('nosniff')
  expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin')
  expect(h['permissions-policy']).toContain('camera=(self)')
  expect(h['cache-control']).toBe('no-cache')
  expect(h['cross-origin-opener-policy']).toBe('same-origin')
  const asset = await page.evaluate(() => (document.querySelector('script[type=module]') as HTMLScriptElement).src)
  const res = await page.request.get(asset)
  expect(res.headers()['cache-control']).toBe('public, max-age=86400')
  expect(res.headers()['cross-origin-resource-policy']).toBe('same-origin')

  // Arquivos de configuração do deploy não são servidos, nem por caminho equivalente (/./_headers, /%5Fredirects).
  for (const path of ['/_headers', '/./_headers', '/a/../_redirects', '/%5Fheaders']) {
    expect((await page.request.get(path)).status(), path).toBe(404)
  }
  // Rota do app aberta direto (link, F5): HTML com 200 pela reescrita do _redirects.
  const deep = await page.request.get('/org/x/obras/y/eap')
  expect(deep.status()).toBe(200)
  expect(deep.headers()['content-type']).toContain('text/html')
  // Chunk ausente (ex.: de um deploy anterior) e rota inexistente: o 404.html próprio com status 404, nunca o
  // index.html com 200, sem cache imutável e com os cabeçalhos de segurança.
  for (const path of ['/assets/nao-existe-abc123.js', '/nao-existe']) {
    const missing = await page.request.get(path)
    expect(missing.status(), path).toBe(404)
    expect(await missing.text()).toContain('Página não encontrada')
    expect(await missing.text()).not.toContain('id="app"')
    const m = missing.headers()
    expect(m['cache-control'] ?? '', path).not.toMatch(/immutable|31536000/)
    expect(m['content-security-policy'], path).toContain("default-src 'self'")
    expect(m['strict-transport-security'], path).toContain('max-age=31536000')
    expect(m['x-content-type-options'], path).toBe('nosniff')
  }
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

test('sem violação de CSP em todas as rotas da equipe (admin), inclusive as que chegam por outros PRs', async ({ browser, baseURL }) => {
  test.setTimeout(180_000)
  const s = await fieldScenario()
  // Admin da empresa: vê também exportação, membros, auditoria e modelos.
  const db = admin()
  const email = `admin-${randomUUID().slice(0, 8)}@teste.local`
  const password = `Teste-${randomUUID()}`
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  const member = await db.from('organization_members').insert({ organization_id: s.orgId, profile_id: data.user.id,
    role: 'admin', created_by: s.userId })
  if (member.error) throw member.error
  const adminUser = { ...s, userId: data.user.id, email, password }

  const context = await browser.newContext({ baseURL })
  const consoleViolations = await watchCsp(context)
  await signIn(context, adminUser)
  const page = await context.newPage()
  await page.goto(`/org/${s.orgId}`)
  // Rotas do próprio router do build: o teste acompanha as telas novas de cada PR sem precisar ser editado.
  // O mount espera a sessão (e, com a fila sob demanda, mais um pouco): lê o router só depois de o app montar.
  await page.waitForFunction(() => Boolean((document.querySelector('#app') as unknown as { __vue_app__?: unknown } | null)?.__vue_app__))
  const paths = await page.evaluate(() => {
    const app = (document.querySelector('#app') as unknown as { __vue_app__: { config: { globalProperties: {
      $router: { getRoutes(): { path: string; redirect?: unknown }[] } } } } }).__vue_app__
    return app.config.globalProperties.$router.getRoutes().filter((r) => !r.redirect).map((r) => r.path)
  })
  const visit = paths
    .filter((p) => !/^\/(portal|entrar|auth|convite)/.test(p) && !p.includes('pathMatch'))
    .filter((p) => (p.match(/:[A-Za-z]+/g) ?? []).every((param) => [':orgId', ':projectId'].includes(param)))
    .map((p) => p.replace(':orgId', s.orgId).replace(':projectId', s.projectId))
  expect(visit.length).toBeGreaterThan(8)
  const failures: string[] = []
  for (const path of [...new Set(visit)]) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const found = await violations(page)
    if (found.length) failures.push(`${path}: ${JSON.stringify(found)}`)
  }
  console.log(`CSP: ${visit.length} rotas visitadas como admin`)
  expect(failures).toEqual([])
  expect(consoleViolations).toEqual([])
  await context.close()
})
