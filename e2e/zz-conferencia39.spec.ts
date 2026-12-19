// DESCARTÁVEL: conferência do #39 e do #99 em 375 px, no build, com o service worker ativo. Não mergear.
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { addUser, admin, authStorageKey, fieldScenario, loginSession, userClient, type FieldScenario } from './support'
import { buildNextVersion, cacheUrls, checkForUpdate, hasWaitingWorker, publishNewServiceWorker, PWA_URL, serveBuilds, waitForControlled } from './pwa-support'

test.use({ baseURL: PWA_URL })
let restore: (() => void) | undefined
test.afterEach(() => { restore?.(); restore = undefined })

const log = (...a: unknown[]) => console.log('>>', test.info().title.split(' ')[0], ...a)

/** Grava a sessão uma vez só. O signIn dos E2E a recoloca a cada carregamento e esconderia o efeito do Sair. */
async function enter(page: Page, s: FieldScenario, base = PWA_URL) {
  const value = await loginSession(s)
  await page.goto(`${base}/entrar`)
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible()
  await page.evaluate(([k, v]) => localStorage.setItem(k as string, v as string), [authStorageKey(), value])
}
const tokenSaved = (page: Page) => page.evaluate((k) => localStorage.getItem(k) !== null, authStorageKey())

/** Banco offline lido sem o app: chaves do cache de leitura e quantidade na fila. */
const device = (page: Page) => page.evaluate(() => new Promise<{ cache: string[]; outbox: number }>((resolve, reject) => {
  const open = indexedDB.open('obra360-offline')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const db = open.result
    if (!db.objectStoreNames.contains('cache')) { db.close(); resolve({ cache: [], outbox: 0 }); return }
    const tx = db.transaction(['cache', 'outbox'])
    const keys = tx.objectStore('cache').getAll()
    const count = tx.objectStore('outbox').count()
    tx.oncomplete = () => { db.close(); resolve({ cache: keys.result.map((r) => JSON.stringify(r)), outbox: count.result }) }
    tx.onerror = () => reject(tx.error)
  }
}))

type FakeAnswer = { part: string; json?: unknown; pdf?: boolean }
/**
 * Respostas simuladas no fetch da página (sem json nem pdf: falha de rede). No WebKit, o context.route não vê os pedidos de uma página
 * controlada pelo service worker. `liberar` volta à rede de verdade, e `pedidos` devolve o corpo do que foi simulado.
 */
async function fakeApi(context: BrowserContext, answers: FakeAnswer[]) {
  await context.addInitScript((rules) => {
    const real = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const request = new Request(input instanceof Request ? input.clone() : input, init)
      const rule = localStorage.getItem('zz-liberado') ? undefined : rules.find((r) => request.url.includes(r.part))
      if (!rule) return real(input, init)
      const sent = JSON.parse(localStorage.getItem('zz-pedidos') ?? '[]') as string[]
      localStorage.setItem('zz-pedidos', JSON.stringify([...sent, await request.text()]))
      if (rule.pdf) return new Response('%PDF-1.4 DEMONSTRATIVO', { headers: { 'content-type': 'application/pdf' } })
      if (rule.json === undefined) throw new TypeError('Failed to fetch')
      return new Response(JSON.stringify(rule.json), { headers: { 'content-type': 'application/json' } })
    }
  }, answers)
}
const liberar = (page: Page) => page.evaluate(() => localStorage.setItem('zz-liberado', '1'))
const pedidos = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('zz-pedidos') ?? '[]') as string[])

/** O service_role não lê daily_reports: a leitura é feita como a própria pessoa. */
async function savedPlans(s: FieldScenario) {
  const { data, error } = await (await userClient(s)).from('daily_reports').select('next_day_plan').eq('project_id', s.projectId)
  if (error) throw error
  return data
}

const body = async (page: Page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 500)
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) })
const rdo = (s: FieldScenario) => `/org/${s.orgId}/obras/${s.projectId}/rdo`
const eap = (s: FieldScenario) => `/org/${s.orgId}/obras/${s.projectId}/eap`
const save = (page: Page) => page.getByRole('button', { name: 'Salvar rascunho' })
const plan = (page: Page) => page.getByLabel('Plano do dia seguinte')

async function openRdo(page: Page, s: FieldScenario) {
  await enter(page, s)
  await page.goto(rdo(s))
  await waitForControlled(page)
  await expect(save(page)).toBeEnabled()
  await expect.poll(async () => (await device(page)).cache.length).toBeGreaterThan(0)
}

/** Sair, aceitando a pergunta; devolve o texto dela e se /entrar abriu de fato (não só a URL). */
async function leave(page: Page) {
  const asked: string[] = []
  page.on('dialog', (d) => { asked.push(d.message()); void d.accept() })
  const start = Date.now()
  await page.getByRole('button', { name: 'Sair' }).click()
  const opened = await page.getByRole('button', { name: 'Enviar link de acesso' }).waitFor({ timeout: 20_000 }).then(() => true, () => false)
  log('Sair:', { aberto: opened, ms: Date.now() - start, url: page.url().replace(/[0-9a-f-]{36}/g, ':id'), perguntas: asked, tela: await body(page).catch(String) })
  return { opened, asked }
}

test('T0 service worker existe e controla a página', async ({ page }) => {
  await page.goto('/entrar')
  log('serviceWorker no navegador:', await page.evaluate(() => 'serviceWorker' in navigator), await page.evaluate(() => navigator.userAgent))
  await waitForControlled(page)
  log('arquivos no precache:', (await cacheUrls(page)).length, 'largura:', await page.evaluate(() => innerWidth))
})

test('T1 abrir sem rede: raiz, RDO e EAP', async ({ context, page }) => {
  const s = await fieldScenario()
  await openRdo(page, s)
  await page.goto(eap(s))
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.close()
  const p = await context.newPage()
  for (const [name, path] of [['raiz', '/'], ['rdo', rdo(s)], ['eap', eap(s)]] as const) {
    const start = Date.now()
    await p.goto(path)
    await expect.soft(p.getByRole('link', { name: 'Obra360' }), name).toBeVisible()
    if (name === 'rdo') await expect.soft(save(p), name).toBeEnabled({ timeout: 20_000 })
    if (name === 'eap') await expect.soft(p.getByText(/Mostrando a EAP salva no aparelho/), name).toBeVisible({ timeout: 20_000 })
    log(name, Date.now() - start, 'ms', 'sem rolagem lateral:', await noSideScroll(p), await body(p))
    // Desde o #33 a fonte da equipe vem num CSS à parte, sob demanda: sem rede, tem de sair do precache.
    await expect.soft.poll(() => p.evaluate(() => [...document.fonts].some((f) => f.family.includes('Barlow') && f.status === 'loaded')), { message: `fonte em ${name}` }).toBe(true)
    await shot(p, `t1-${name}`)
  }
})

test('T2 sair sem rede, sem pendências', async ({ context, page }) => {
  const s = await fieldScenario()
  await openRdo(page, s)
  await context.setOffline(true)
  const { opened } = await leave(page)
  await shot(page, 't2-depois')
  expect.soft(opened, '/entrar abriu sem rede').toBe(true)
  expect.soft(new URL(page.url()).pathname).toBe('/entrar')
  await expect.soft(page.locator('.switching-overlay')).toHaveCount(0)
  const left = await device(page)
  log('cache de leitura depois de sair:', left.cache.length, 'fila:', left.outbox, 'token guardado:', await tokenSaved(page))
  expect.soft(left.cache, 'cache de leitura limpo').toEqual([])
  expect.soft(await tokenSaved(page), 'token removido').toBe(false)
  // Ainda sem rede, a tela da pessoa que saiu não volta, nem pelo endereço nem pelo botão voltar.
  await page.goto(rdo(s)).catch((e) => log('goto', String(e).slice(0, 120)))
  await page.waitForTimeout(1500)
  log('RDO pelo endereço:', new URL(page.url()).pathname, await body(page))
  expect.soft(await body(page)).not.toContain('Relatório Diário')
  await page.goBack().catch(() => undefined)
  await page.waitForTimeout(1500)
  log('voltar:', new URL(page.url()).pathname, await body(page))
  expect.soft(await body(page)).not.toContain(s.email)
  expect.soft(await body(page)).not.toContain('Relatório Diário')
})

test('T3 sair sem rede com 1 item pendente; o item sai no próximo login', async ({ context, page }) => {
  const s = await fieldScenario()
  await openRdo(page, s)
  await context.setOffline(true)
  await plan(page).fill('Plano pendente DEMONSTRATIVO')
  await save(page).click()
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho', { timeout: 20_000 })
  const { opened, asked } = await leave(page)
  expect.soft(opened).toBe(true)
  expect.soft(asked.length, 'perguntou antes de sair').toBe(1)
  const left = await device(page)
  log('cache:', left.cache.length, 'fila:', left.outbox, 'tela:', await body(page))
  expect.soft(left.cache).toEqual([])
  expect.soft(left.outbox, 'fila mantida').toBe(1)
  await context.setOffline(false)
  await enter(page, s)
  await page.goto(rdo(s))
  await expect.poll(async () => (await device(page)).outbox, { timeout: 30_000 }).toBe(0)
  const data = await savedPlans(s)
  log('no servidor:', data)
  expect(data).toEqual([{ next_day_plan: 'Plano pendente DEMONSTRATIVO' }])
})

async function assertNothingOf(page: Page, a: FieldScenario, label: string) {
  const text = await body(page)
  log(label, new URL(page.url()).pathname.replace(/[0-9a-f-]{36}/g, ':id'), text)
  const name = (await admin().from('projects').select('name').eq('id', a.projectId).single()).data?.name as string
  expect.soft(text, label).not.toContain(name)
  expect.soft(text, label).not.toContain(a.email)
  expect.soft(text, label).not.toContain('Segredo de A')
}

test('T4 troca de conta: B não vê nada de A, com e sem rede', async ({ context, page }) => {
  const a = await fieldScenario()
  const b = await fieldScenario()
  await openRdo(page, a)
  await plan(page).fill('Segredo de A DEMONSTRATIVO')
  await save(page).click()
  await expect(page.getByText('Rascunho salvo.')).toBeVisible()
  await context.setOffline(true)
  await leave(page)
  await context.setOffline(false)
  await enter(page, b)
  await page.goto(rdo(b))
  await expect(save(page)).toBeEnabled()
  await assertNothingOf(page, a, 'B na própria obra')
  const cache = (await device(page)).cache.join()
  expect.soft(cache.includes(a.projectId) || cache.includes('Segredo de A'), 'cache sem dados de A').toBe(false)
  await page.goto(rdo(a))
  await page.waitForTimeout(3000)
  await assertNothingOf(page, a, 'B no endereço da obra de A')
  await context.setOffline(true)
  await page.goto(rdo(a))
  await page.waitForTimeout(9000)
  await assertNothingOf(page, a, 'B no endereço da obra de A, sem rede')
})

test('T5 troca de conta em outra aba: a tela de A, com texto digitado, é descartada', async ({ context, page }) => {
  const a = await fieldScenario()
  const b = await fieldScenario()
  await openRdo(page, a)
  await plan(page).fill('Segredo de A DEMONSTRATIVO')
  await page.evaluate(([key, value]) => {
    localStorage.setItem(key as string, value as string)
    new BroadcastChannel(key as string).postMessage({ event: 'SIGNED_IN', session: JSON.parse(value as string) })
  }, [authStorageKey(), await loginSession(b)])
  await expect(page).not.toHaveURL(new RegExp(a.projectId), { timeout: 20_000 })
  await expect(page.locator('.switching-overlay')).toHaveCount(0, { timeout: 20_000 })
  await page.waitForTimeout(1500)
  await assertNothingOf(page, a, 'aba antiga')
  const left = await device(page)
  log('cache com A:', left.cache.filter((r) => r.includes(a.projectId)).length, 'fila:', left.outbox)
  expect.soft(left.cache.filter((r) => r.includes(a.projectId)), 'cache de A fora do aparelho').toEqual([])
  await context.close()
})

test('T6 versão nova com texto digitado: pergunta, cancela, salva e atualiza', async ({ page }) => {
  const s = await fieldScenario()
  await openRdo(page, s)
  await plan(page).fill('Texto digitado DEMONSTRATIVO')
  restore = publishNewServiceWorker()
  await checkForUpdate(page)
  const banner = page.getByRole('status').filter({ hasText: 'Nova versão disponível' })
  await expect(banner).toBeVisible()
  await expect(plan(page)).toHaveValue('Texto digitado DEMONSTRATIVO')
  log('aviso sem rolagem lateral:', await noSideScroll(page))
  await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
  const question = page.getByRole('alertdialog')
  await expect(question).toContainText('Há alterações nesta tela que ainda não foram salvas')
  await shot(page, 't6-pergunta')
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(question).toBeHidden()
  await expect(plan(page)).toHaveValue('Texto digitado DEMONSTRATIVO')
  expect(await hasWaitingWorker(page)).toBe(true)
  await save(page).click()
  await expect(page.getByText('Rascunho salvo.')).toBeVisible()
  await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
  await expect.poll(() => hasWaitingWorker(page), { timeout: 20_000 }).toBe(false)
  await expect(plan(page)).toHaveValue('Texto digitado DEMONSTRATIVO', { timeout: 20_000 })
  await expect(banner).toBeHidden()
})

/** Outra aba do mesmo aparelho recebe a versão nova e toca em "Atualizar": o service worker troca em todas as abas. */
async function openOtherTab(context: BrowserContext) {
  const other = await context.newPage()
  await other.goto(`${PWA_URL}/entrar`)
  await waitForControlled(other)
  return other
}
async function updateFromOtherTab(context: BrowserContext, opened?: Page) {
  const other = opened ?? await openOtherTab(context)
  restore = publishNewServiceWorker()
  await checkForUpdate(other)
  await other.getByRole('button', { name: 'Atualizar', exact: true }).click()
  // Edição só existe na outra aba; item pendente faria esta perguntar.
  await expect.poll(() => hasWaitingWorker(other), { timeout: 20_000 }).toBe(false)
  await other.close()
}

/** Marca a página: se ela recarregar sozinha, a marca some. */
const mark = (page: Page) => page.evaluate(() => { (window as unknown as { marca?: boolean }).marca = true })
const marked = (page: Page) => page.evaluate(() => (window as unknown as { marca?: boolean }).marca === true)

test('T7 outra aba atualiza: a aba com texto digitado não recarrega sozinha', async ({ context, page }) => {
  const s = await fieldScenario()
  await openRdo(page, s)
  await plan(page).fill('Texto da aba 1 DEMONSTRATIVO')
  await updateFromOtherTab(context)
  await page.bringToFront()
  await expect(page.getByText('O app foi atualizado. Salve o que está editando e toque em Recarregar.')).toBeVisible({ timeout: 15_000 })
  await expect(plan(page)).toHaveValue('Texto da aba 1 DEMONSTRATIVO')
  await shot(page, 't7-aba-com-texto')
  await save(page).click()
  await expect(page.getByText('Rascunho salvo.')).toBeVisible()
  await page.getByRole('button', { name: 'Recarregar', exact: true }).click()
  await expect(plan(page)).toHaveValue('Texto da aba 1 DEMONSTRATIVO', { timeout: 20_000 })
})

/** Servidor que deixou de ter os arquivos desta versão: só o index.html responde, /assets dá 404. */
async function emptiedServer(page: Page, context: BrowserContext, s: FieldScenario, path: string) {
  mkdirSync('dist-sem-arquivos', { recursive: true })
  copyFileSync('dist/index.html', 'dist-sem-arquivos/index.html')
  const server = await serveBuilds(5186, 'dist')
  const missing: string[] = []
  context.on('response', (r) => { if (r.status() === 404) missing.push(new URL(r.url()).pathname) })
  await enter(page, s, server.url)
  await page.goto(`${server.url}${path}`)
  await waitForControlled(page)
  return { server, missing }
}

test('T8 portal: rodapé, canal do titular e aviso de versão saem do precache', async ({ context, page }) => {
  const staff = await fieldScenario()
  const project = `/portal/obras/${staff.projectId}`
  const { server, missing } = await emptiedServer(page, context, await addUser(staff, 'client'), project)
  try {
    const names = (await cacheUrls(page)).map((u) => new URL(u).pathname)
    for (const part of ['PortalFooter', 'UpdateBanner', 'AnnouncementsBar', 'PortalGalleryView', 'PortalDocumentsView', 'LoginView']) {
      const found = names.some((n) => n.includes(part))
      log('no precache:', part, found)
      expect.soft(found, part).toBe(true)
    }
    server.use('dist-sem-arquivos')
    const footer = page.locator('.portal-legal-footer')
    for (const [where, heading] of [['', null], ['/fotos', 'Galeria de fotos'], ['/documentos', 'Documentos da obra']] as const) {
      await page.goto(`${server.url}${project}${where}`)
      if (heading) await expect.soft(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible()
      await expect.soft(footer.getByRole('link', { name: 'lgpd@example.com' }), `rodapé em ${where || 'resumo'}`).toBeVisible()
      log(where || 'resumo', 'sem rolagem lateral:', await noSideScroll(page))
    }
    await shot(page, 't8-portal')
    log('404:', missing)
    expect.soft(missing.filter((m) => m.startsWith('/assets/'))).toEqual([])
    await context.setOffline(true)
    await page.goto(`${server.url}${project}`)
    await page.waitForTimeout(3000)
    log('portal sem rede:', await body(page))
    await expect.soft(page.locator('body')).not.toHaveText(/^\s*$/)
  } finally { await server.close() }
})

test('T9 avisos da plataforma na equipe saem do precache', async ({ context, page }) => {
  const s = await fieldScenario()
  const title = `Aviso ${s.orgId.slice(0, 8)} DEMONSTRATIVO`
  const { data, error } = await admin().from('platform_announcements').insert({ title, body: 'Texto DEMONSTRATIVO do aviso', created_by: s.userId }).select('id').single()
  if (error) throw error
  const { server, missing } = await emptiedServer(page, context, s, '/perfil')
  try {
    server.use('dist-sem-arquivos')
    await page.goto(`${server.url}/perfil`)
    await expect(page.getByText(title)).toBeVisible()
    await page.getByRole('button', { name: `Dispensar aviso: ${title}` }).click()
    await expect(page.getByText(title)).toBeHidden()
    log('404:', missing, 'sem rolagem lateral:', await noSideScroll(page))
    expect(missing.filter((m) => m.startsWith('/assets/'))).toEqual([])
  } finally {
    await admin().from('platform_announcements').update({ archived_at: new Date().toISOString() }).eq('id', data.id)
    await server.close()
  }
})

/** sw.js de desligamento do repositório: arquivo .js, ou o primeiro bloco de código de um .md, que cancela o registro. */
function killSwitch(): { from: string; code: string } | null {
  let files: string[]
  try {
    files = execFileSync('git', ['grep', '-lE', 'registration\\.unregister\\(', '--', ':!e2e', ':!src'], { encoding: 'utf8' }).split('\n').filter(Boolean)
  } catch { return null } // git grep sai com 1 quando não acha nada
  const js = files.find((f) => /\.m?js$/.test(f))
  if (js) return { from: js, code: readFileSync(js, 'utf8') }
  for (const f of files.filter((f) => f.endsWith('.md'))) {
    const block = [...readFileSync(f, 'utf8').matchAll(/```[a-z]*\r?\n([\s\S]*?)```/g)].map((m) => m[1] as string).find((c) => c.includes('registration.unregister('))
    if (block) return { from: f, code: block }
  }
  return null
}

test('T10 sw.js de desligamento: volta ao build anterior e a fila continua no aparelho', async ({ context, page }) => {
  test.setTimeout(240_000)
  const kill = killSwitch()
  log('sw.js de desligamento:', kill?.from ?? 'não existe neste head')
  test.skip(!kill, 'o repositório não tem sw.js de desligamento neste head')
  buildNextVersion('dist-e2e-anterior', 'Obra360 anterior', ['--config', 'e2e/sem-pwa.config.ts'])
  writeFileSync('dist-e2e-anterior/sw.js', kill!.code)
  const server = await serveBuilds(5186, 'dist')
  try {
    const s = await fieldScenario()
    await fakeApi(context, [{ part: '/rpc/save_daily_report' }])
    await enter(page, s, server.url)
    await page.goto(`${server.url}${rdo(s)}`)
    await waitForControlled(page)
    await expect(save(page)).toBeEnabled()
    await plan(page).fill('Fila DEMONSTRATIVO')
    await save(page).click()
    await expect.poll(async () => (await device(page)).outbox, { timeout: 20_000 }).toBe(1)
    server.use('dist-e2e-anterior')
    await checkForUpdate(page).catch((e) => log('update:', String(e).slice(0, 120)))
    await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())).catch(() => null), { timeout: 30_000 }).toBe(false)
    log('título antes de reabrir:', await page.title())
    await page.close()
    const p = await context.newPage()
    await p.goto(`${server.url}${rdo(s)}`)
    await expect(p).toHaveTitle('Obra360 anterior')
    const left = await device(p)
    log('fila depois do desligamento:', left.outbox, 'caches:', await p.evaluate(() => caches.keys()))
    expect(left.outbox).toBe(1)
    await liberar(p)
    await p.reload()
    await expect.poll(async () => (await device(p)).outbox, { timeout: 60_000 }).toBe(0)
    const data = await savedPlans(s)
    expect(data).toEqual([{ next_day_plan: 'Fila DEMONSTRATIVO' }])
  } finally { await server.close() }
})

/** Serve a pasta como o Cloudflare (dist/_headers), pelo script do projeto. */
async function serveWithHeaders(cwd: string) {
  const child = spawn(process.execPath, ['../scripts/serve-dist.mjs', '5187'], { cwd, stdio: 'pipe' })
  await new Promise<void>((resolve, reject) => {
    child.stdout.once('data', () => resolve())
    child.once('exit', (code) => reject(new Error(`serve-dist saiu com ${code}`)))
  })
  return () => new Promise<void>((resolve) => { child.removeAllListeners('exit'); child.once('exit', () => resolve()); child.kill() })
}

test('T11 deploy que muda só os cabeçalhos: a CSP nova chega depois de atualizar', async ({ page }) => {
  test.setTimeout(240_000)
  const template = readFileSync('public/_headers', 'utf8')
  buildNextVersion('dist-e2e-csp-a/dist', 'Obra360')
  try {
    writeFileSync('public/_headers', template.replace("object-src 'none';", "object-src 'none'; frame-src 'none';"))
    buildNextVersion('dist-e2e-csp-b/dist', 'Obra360')
  } finally { writeFileSync('public/_headers', template) }
  const file = (v: string, f: string) => readFileSync(`dist-e2e-csp-${v}/dist/${f}`, 'utf8')
  expect(file('b', '_headers')).toContain("frame-src 'none'")
  expect(file('a', 'index.html'), 'só os cabeçalhos mudam').toBe(file('b', 'index.html'))
  log('sw.js mudou com os cabeçalhos:', file('a', 'sw.js') !== file('b', 'sw.js'))
  const csp = async () => (await page.goto('http://127.0.0.1:5187/entrar'))?.headers()['content-security-policy'] ?? ''
  let stop = await serveWithHeaders('dist-e2e-csp-a')
  try {
    await csp()
    await waitForControlled(page)
    expect(await csp()).not.toContain('frame-src')
    await stop()
    stop = await serveWithHeaders('dist-e2e-csp-b')
    await checkForUpdate(page)
    const waiting = await expect.poll(() => hasWaitingWorker(page), { timeout: 15_000 }).toBe(true).then(() => true, () => false)
    log('versão nova oferecida:', waiting)
    if (waiting) {
      await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
      await expect.poll(() => hasWaitingWorker(page), { timeout: 20_000 }).toBe(false)
      await page.waitForTimeout(1500)
    }
    const after = await csp()
    log('CSP depois:', after.slice(0, 400))
    expect(after).toContain("frame-src 'none'")
  } finally { await stop() }
})

test('T12 /relatorio aberto enquanto outra aba atualiza: o acesso continua', async ({ context, page }) => {
  const token = randomBytes(32).toString('hex')
  const id = '00000000-0000-4000-8000-000000000000'
  // Resposta simulada: aqui importa a aba guardar o link, não a geração do PDF.
  await fakeApi(context, [
    { part: '/functions/v1/report-pdf', json: { path: `/storage/v1/object/sign/org-files/org/${id}/project/${id}/reports/${id}/display?token=x` } },
    { part: '/storage/v1/object/sign/org-files/', pdf: true },
  ])
  await page.goto('/entrar')
  await waitForControlled(page)
  await page.goto(`/relatorio#${token}`)
  await expect(page.getByRole('heading', { name: 'Relatório compartilhado' })).toBeVisible()
  await expect(page).toHaveURL(/\/relatorio$/)
  await page.getByRole('button', { name: 'Acessar relatório' }).click()
  await expect(page.getByText('PDF pronto.')).toBeVisible()
  await mark(page)
  await updateFromOtherTab(context)
  await page.bringToFront()
  await page.waitForTimeout(3000)
  log('recarregou sozinha:', !await marked(page), await body(page))
  await page.getByRole('button', { name: /^(Acessar relatório|Renovar acesso)$/ }).click()
  await expect(page.getByText('PDF pronto.')).toBeVisible()
  const tokens = (await pedidos(page)).filter(Boolean).map((sent) => (JSON.parse(sent) as { token?: string }).token)
  expect(tokens).toEqual([token, token])
})

test('T13 nome no convite, com outra aba atualizando', async ({ context, page }) => {
  const host = await fieldScenario()
  const guest = await fieldScenario()
  const token = randomBytes(24).toString('hex')
  const { error } = await admin().from('invitations').insert({ organization_id: host.orgId, email: guest.email, role: 'collaborator',
    created_by: host.userId, token_hash: createHash('sha256').update(token, 'utf8').digest('hex'),
    expires_at: new Date(Date.now() + 24 * 60 * 60_000).toISOString() })
  if (error) throw error
  await enter(page, guest)
  await waitForControlled(page)
  await page.goto(`/convite/${token}`)
  const name = page.getByLabel('Nome completo')
  await name.fill('Pessoa DEMONSTRATIVO')
  await mark(page)
  await updateFromOtherTab(context)
  await page.bringToFront()
  await page.waitForTimeout(3000)
  log('recarregou sozinha:', !await marked(page), 'nome:', await name.inputValue())
  await expect(name).toHaveValue('Pessoa DEMONSTRATIVO')
})

// Um campo por vez: com todos preenchidos, um só já seguraria a recarga e esconderia a falta dos outros.
for (const field of ['Peso (relativo aos itens do mesmo nível)', 'Unidade (opcional)', 'Quantidade planejada']) {
  test(`T14 EAP, só "${field}" digitado, com outra aba atualizando`, async ({ context, page }) => {
    const s = await fieldScenario()
    await enter(page, await addUser(s, 'engineer'))
    await page.goto(eap(s))
    await waitForControlled(page)
    const form = page.getByRole('form', { name: 'Incluir item na EAP' })
    if (field === 'Quantidade planejada') await form.getByLabel('Medição').selectOption('quantity')
    const input = form.getByLabel(field)
    await input.fill('7')
    await mark(page)
    await updateFromOtherTab(context)
    await page.bringToFront()
    await page.waitForTimeout(3000)
    log(field, 'recarregou sozinha:', !await marked(page), 'campo na tela:', await input.count())
    await expect(input).toHaveValue('7')
  })
}

test('T15 foto em preparo, com outra aba atualizando: a foto chega à fila', async ({ context, page }) => {
  const s = await fieldScenario()
  await fakeApi(context, [{ part: '/functions/v1/project-photo' }])
  await enter(page, s)
  await page.goto(eap(s))
  await waitForControlled(page)
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 900
    canvas.getContext('2d')!.fillRect(0, 0, 1200, 900)
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1] as string
  })
  // Segura o preparo até soltar, como um aparelho lento com foto grande. Se a aba recarregar, o preparo se perde.
  await page.evaluate(() => {
    const w = window as unknown as { soltar?: () => void; preparando?: boolean }
    const original = window.createImageBitmap.bind(window) as (...a: unknown[]) => Promise<ImageBitmap>
    const gate = new Promise<void>((resolve) => { w.soltar = resolve })
    window.createImageBitmap = (async (...a: unknown[]) => { w.preparando = true; await gate; return original(...a) }) as typeof window.createImageBitmap
  })
  // O envio falha por rede: a foto tem de ficar na fila, e não sumir como enviada.
  await page.getByTestId(`foto-rapida-${s.nodeId}`).setInputFiles({ name: 'DEMO.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') })
  await expect.poll(() => page.evaluate(() => (window as unknown as { preparando?: boolean }).preparando === true)).toBe(true)
  expect((await device(page)).outbox, 'ainda em preparo').toBe(0)
  await mark(page)
  await updateFromOtherTab(context)
  await page.bringToFront()
  await page.waitForTimeout(3000)
  log('recarregou sozinha:', !await marked(page), await body(page))
  await page.evaluate(() => (window as unknown as { soltar?: () => void }).soltar?.())
  await expect.poll(async () => (await device(page).catch(() => null))?.outbox, { timeout: 20_000 }).toBe(1)
})

test('T16 link de convite recém-criado, com outra aba atualizando: o link continua na tela', async ({ context, page }) => {
  const s = await fieldScenario()
  const { error } = await admin().from('organization_members').update({ role: 'admin' }).eq('organization_id', s.orgId).eq('profile_id', s.userId)
  if (error) throw error
  await enter(page, s)
  await page.goto(`/org/${s.orgId}/membros`)
  await waitForControlled(page)
  const form = page.getByRole('region', { name: 'Convidar pessoa' })
  await form.getByLabel('E-mail').fill(`convite-demonstrativo-${randomBytes(6).toString('hex')}@teste.local`)
  await form.getByRole('button', { name: 'Gerar link de convite' }).click()
  const link = form.getByRole('textbox', { name: 'Link do convite' })
  await expect(link).toHaveValue(/\/convite\/[^/]+$/)
  const value = await link.inputValue()
  await mark(page)
  await updateFromOtherTab(context)
  await page.bringToFront()
  await page.waitForTimeout(3000)
  log('recarregou sozinha:', !await marked(page), 'link na tela:', await link.count())
  await expect(link).toHaveValue(value)
})

/** Relatório publicado e link simulados: aqui importa a tela guardar o link, não a geração do PDF. */
async function newReportLink(context: BrowserContext, page: Page, before: () => Promise<unknown> = async () => undefined) {
  const s = await fieldScenario()
  const token = randomBytes(32).toString('hex')
  await fakeApi(context, [
    { part: '/rest/v1/report_snapshots?', json: [{ id: '00000000-0000-4000-8000-000000000000', kind: 'progress_weekly', period_start: '2026-12-07',
      period_end: '2026-12-13', generated_at: '2026-12-14T12:00:00Z', publish_to_client: true, withdrawn_at: null }] },
    { part: '/rest/v1/rpc/create_report_link', json: { token } },
  ])
  await enter(page, await addUser(s, 'engineer'))
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/relatorios`)
  await waitForControlled(page)
  await before()
  await page.getByRole('button', { name: /^Criar link/ }).click()
  const link = page.getByLabel('Link do relatório', { exact: true })
  await expect(link).toHaveValue(`${PWA_URL}/relatorio#${token}`)
  await mark(page)
  return { link, value: `${PWA_URL}/relatorio#${token}` }
}

test('T17 link de relatório recém-criado, com outra aba atualizando: o link continua na tela', async ({ context, page }) => {
  // A outra aba abre antes do link: assim só a atualização é medida aqui (a abertura é o T17b).
  let other: Page | undefined
  const { link, value } = await newReportLink(context, page, async () => { other = await openOtherTab(context); await page.bringToFront() })
  await updateFromOtherTab(context, other)
  await page.bringToFront()
  await page.waitForTimeout(3000)
  log('recarregou sozinha:', !await marked(page), 'link na tela:', await link.count())
  await expect(link).toHaveValue(value)
})

test('T17b link de relatório recém-criado: abrir o app em outra aba não apaga o link', async ({ context, page }) => {
  const { link, value } = await newReportLink(context, page)
  const other = await openOtherTab(context)
  await other.close()
  await page.bringToFront()
  await page.waitForTimeout(3000)
  log('recarregou sozinha:', !await marked(page), 'link na tela:', await link.count())
  await expect(link).toHaveValue(value)
})

// #99 (Sair sem rede). No head do #39 sozinho estes casos são pulados.
const has99 = readFileSync('src/app/App.vue', 'utf8').includes('stuckUrl')

test('T18 #99: sem service worker, Sair sem rede mostra a tela de saída e "Tentar novamente" abre /entrar', async ({ browser, browserName }) => {
  test.skip(!has99, 'só no #99')
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 375, height: 812 } })
  try {
    const page = await context.newPage()
    const s = await fieldScenario()
    await enter(page, s)
    await page.goto(`${PWA_URL}${rdo(s)}`)
    await expect(save(page)).toBeEnabled()
    await expect.poll(async () => (await device(page)).cache.length).toBeGreaterThan(0)
    expect(await page.evaluate(() => !!navigator.serviceWorker?.controller)).toBe(false)
    const isEntry = (url: URL) => url.pathname === '/entrar'
    // WebKit: falta de rede de verdade. O Chromium trocaria pela página de erro dele; o 204 mantém a página antiga.
    if (browserName !== 'webkit') await page.route(isEntry, (route) => route.fulfill({ status: 204 }))
    await context.setOffline(true)
    page.on('dialog', (d) => void d.accept())
    const start = Date.now()
    await page.getByRole('button', { name: 'Sair' }).click()
    const exit = page.getByText('Sessão encerrada. Sem internet para abrir a entrada.').last()
    await expect(exit).toBeVisible({ timeout: 30_000 })
    log('tela de saída em ms:', Date.now() - start, await body(page))
    await shot(page, 'saida-sem-rede')
    expect(await noSideScroll(page)).toBe(true)
    expect((await device(page)).cache).toEqual([])
    expect(await tokenSaved(page)).toBe(false)
    const html = await page.content()
    for (const text of [s.email, 'Salvar rascunho']) expect(html).not.toContain(text)
    // Ainda sem rede: tentar de novo não pode abrir nada nem travar.
    await page.getByRole('button', { name: 'Tentar novamente' }).click()
    await expect(page.getByRole('button', { name: 'Tentando…' })).toHaveAttribute('aria-disabled', 'true')
    await expect(page.getByRole('button', { name: 'Tentar novamente' })).toBeVisible({ timeout: 15_000 })
    await context.setOffline(false)
    if (browserName !== 'webkit') await page.unroute(isEntry)
    await page.getByRole('button', { name: 'Tentar novamente' }).click()
    await expect(page.getByRole('button', { name: 'Enviar link de acesso' })).toBeVisible({ timeout: 20_000 })
    await expect(page).toHaveURL(`${PWA_URL}/entrar`)
    expect(await body(page)).not.toContain(s.email)
  } finally { await context.close() }
})

test('T19 #99: com service worker, Sair sem rede abre a entrada do aparelho, sem a tela de saída', async ({ context, page }) => {
  test.skip(!has99, 'só no #99')
  const s = await fieldScenario()
  await openRdo(page, s)
  await context.setOffline(true)
  const { opened } = await leave(page)
  expect(opened).toBe(true)
  // Passa do prazo de 5 s: a tela de saída não pode aparecer depois.
  await page.waitForTimeout(6000)
  await expect(page.getByText('Sessão encerrada.')).toHaveCount(0)
  expect((await device(page)).cache).toEqual([])
  expect(await tokenSaved(page)).toBe(false)
})

test('T20 #99: com rede e a entrada demorando, o texto não fala em falta de internet', async ({ browser }) => {
  test.skip(!has99, 'só no #99')
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 375, height: 812 } })
  try {
    const page = await context.newPage()
    const s = await fieldScenario()
    await enter(page, s)
    await page.goto(`${PWA_URL}${rdo(s)}`)
    await expect(save(page)).toBeEnabled()
    await page.route((url) => url.pathname === '/entrar', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 12_000))
      await route.continue().catch(() => undefined)
    })
    // Com a navegação em andamento, o Playwright não lê a tela antiga: a própria página anota o que mostrou.
    await page.evaluate(() => new MutationObserver(() => {
      const text = document.body.innerText
      if (text.includes('Sessão encerrada.')) localStorage.setItem('zz-tela', text)
    }).observe(document.body, { childList: true, subtree: true, characterData: true }))
    await page.getByRole('button', { name: 'Sair' }).click()
    await expect(page.getByRole('button', { name: 'Enviar link de acesso' })).toBeVisible({ timeout: 45_000 })
    const shown = await page.evaluate(() => localStorage.getItem('zz-tela') ?? '')
    log('tela durante a espera:', shown.replace(/\s+/g, ' '))
    expect(shown).toContain('Sessão encerrada. A entrada ainda não abriu.')
    expect(shown).not.toContain('Sem internet')
  } finally { await context.close() }
})

/** Nenhum erro de página e nenhum componente que virou tag desconhecida (componente que o build não resolveu). */
async function healthy(page: Page, path: string, errors: string[]) {
  await page.goto(path)
  await expect(page.locator('main').first()).toBeVisible({ timeout: 20_000 })
  await page.waitForLoadState('networkidle')
  const unknown = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e instanceof HTMLUnknownElement).map((e) => e.localName))
  log(path.replace(/[0-9a-f-]{36}/g, ':id'), (await page.locator('main').first().innerText()).replace(/\s+/g, ' ').slice(0, 160))
  expect({ path, unknown, errors: errors.splice(0) }).toEqual({ path, unknown: [], errors: [] })
}

test('T21 telas públicas no build: sem erro de página nem componente sem resolver', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const path of ['/entrar', '/relatorio']) await healthy(page, path, errors)
})

test('T22 telas da equipe no build: sem erro de página nem componente sem resolver', async ({ page }) => {
  test.setTimeout(240_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const s = await fieldScenario()
  const { error } = await admin().from('organization_members').update({ role: 'admin' }).eq('organization_id', s.orgId).eq('profile_id', s.userId)
  if (error) throw error
  await enter(page, s)
  const org = `/org/${s.orgId}`
  const project = `${org}/obras/${s.projectId}`
  for (const path of ['/perfil', '/criar-empresa', org, `${org}/membros`, `${org}/exportar-dados`, `${org}/clientes`, `${org}/obras/nova`, `${org}/modelos-fvs`,
    project, ...['eap', 'rdo', 'relatorios', 'qualidade', 'avisos', 'responsabilidade-tecnica', 'auditoria'].map((p) => `${project}/${p}`)]) await healthy(page, path, errors)
})
