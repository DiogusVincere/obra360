// DESCARTÁVEL: roteiro do #52 (cópia só para leitura, sem rede e com o login vencido). API toda simulada. Não mergear.
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { waitForControlled } from './pwa-support'

test.use({ baseURL: `http://localhost:${process.env.E2E_PWA_PORT ?? 5184}` })

const ORG = '00000000-0000-4000-8000-0000000000aa'
const OBRA = '00000000-0000-4000-8000-0000000000bb'
const NO = '00000000-0000-4000-8000-0000000000cc'
const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const KEY = `sb-${new URL(process.env.E2E_SUPABASE_URL as string).hostname.split('.')[0]}-auth-token`
const base = `/org/${ORG}/obras/${OBRA}`
const SERVICO = 'Alvenaria DEMONSTRATIVO'
const NOTA = 'Concretagem DEMONSTRATIVO às 15h'
const log = (...a: unknown[]) => console.log('>>', test.info().title.split(' ')[0], ...a)

function sessao(id: string, venceuHaS = -3600) {
  const exp = Math.floor(Date.now() / 1000) - venceuHaS
  const parte = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
  const user = { id, aud: 'authenticated', role: 'authenticated', email: `${id.slice(-1)}@example.com`, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
  return { access_token: `${parte({ alg: 'HS256', typ: 'JWT' })}.${parte({ sub: id, role: 'authenticated', exp, iat: exp - 3600 })}.x`,
    refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: exp, user }
}

/** ok = servidor responde; corte = sem rede; semalcance = API cai, mas o aparelho diz que há rede; lenta = nada responde; recusa = renovação recusada. */
type Modo = 'ok' | 'corte' | 'semalcance' | 'lenta' | 'recusa'

async function simular(context: BrowserContext) {
  await context.addInitScript(({ org, obra, no, servico, nota, a, nova }) => {
    const modo = () => localStorage.getItem('zz-modo') ?? 'ok'
    Object.defineProperty(navigator, 'onLine', { get: () => modo() !== 'corte', configurable: true })
    const hoje = new Intl.DateTimeFormat('en-CA').format(new Date())
    const eap = { id: no, organization_id: org, project_id: obra, parent_id: null, name: servico, kind: 'service', position: 0, weight: 1, percent: 10,
      executed_qty: null, planned_qty: null, unit: null, measurement_method: 'percent', status: 'in_progress', op_status: 'in_progress', operational_status: 'in_progress',
      quality_status: 'not_applicable', requires_inspection: false, visible_to_client: false, is_active: true, active: true, archived_at: null, path: '1',
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }
    const rdo = { id: '00000000-0000-4000-8000-0000000000dd', organization_id: org, project_id: obra, report_date: hoje, status: 'draft', revision: 1,
      weather_morning: 'sunny', weather_afternoon: null, workable_morning: true, workable_afternoon: null, morning_note: null, afternoon_note: null, no_activity: false,
      materials_note: null, visits_note: null, occurrences_note: nota, pending_note: null, next_day_plan: null, created_by: a,
      daily_report_entries: [{ id: '00000000-0000-4000-8000-0000000000e1', type: 'workforce', role_name: 'Pedreiro', own_or_third: 'own', quantity: 2 }],
      daily_report_services: [], daily_report_photos: [] }
    const real = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const pedido = new Request(input instanceof Request ? input.clone() : input, init)
      const url = decodeURIComponent(pedido.url)
      if (!/\/(rest|auth|functions|storage)\/v1\//.test(url)) return real(input, init)
      const m = modo()
      localStorage.setItem('zz-pedidos', `${localStorage.getItem('zz-pedidos') ?? ''}${m} ${pedido.method} ${new URL(url).pathname};`)
      if (m === 'corte' || m === 'semalcance') throw new TypeError('Failed to fetch')
      if (m === 'lenta') {
        while (modo() === 'lenta') await new Promise((r) => setTimeout(r, 100))
        return window.fetch(input, init)
      }
      const responder = (corpo: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } })
      if (url.includes('/auth/v1/token')) {
        return m === 'recusa' ? responder({ code: 'refresh_token_not_found', error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 400) : responder(JSON.parse(nova))
      }
      if (url.includes('/auth/v1/logout')) return responder(null, 204)
      let corpo: unknown = []
      if (url.includes('/organization_members?')) corpo = [{ id: 'm', role: 'engineer', can_manage_users: false, status: 'active', organization_id: org,
        organizations: { id: org, name: 'Empresa DEMONSTRATIVO' } }]
      else if (url.includes('/organizations?')) corpo = [{ id: org, name: 'Empresa DEMONSTRATIVO', legal_name: null }]
      else if (url.includes('/projects?')) corpo = [{ id: obra, name: 'Obra DEMONSTRATIVO', status: 'in_progress', archived_at: null }]
      else if (url.includes('/wbs_nodes?')) corpo = [eap]
      else if (url.includes('/rpc/get_project_progress')) corpo = [{ node_id: null, physical: 10, validated: 0, weights_defaulted: false },
        { node_id: no, physical: 10, validated: 0, weights_defaulted: false }]
      else if (url.includes('/daily_reports?')) corpo = url.includes('select=report_date,status') ? [{ report_date: hoje, status: 'draft' }] : [rdo]
      else if (url.includes('/rpc/platform_is_admin')) corpo = false
      const umSo = (pedido.headers.get('accept') ?? '').includes('pgrst.object') && Array.isArray(corpo)
      return responder(umSo ? (corpo as unknown[])[0] ?? null : corpo)
    }
  }, { org: ORG, obra: OBRA, no: NO, servico: SERVICO, nota: NOTA, a: A, nova: JSON.stringify(sessao(A)) })
}

const modo = (page: Page, m: Modo) => page.evaluate((v) => {
  localStorage.setItem('zz-modo', v)
  window.dispatchEvent(new Event(v === 'corte' ? 'offline' : 'online'))
}, m)
const pedidos = (page: Page) => page.evaluate(() => (localStorage.getItem('zz-pedidos') ?? '').split(';').filter(Boolean))
/** Chamadas de gravação (tudo que não é leitura nem a própria renovação da sessão). */
const gravacoes = async (page: Page) => (await pedidos(page)).filter((p) => !/ (GET|HEAD) /.test(p) && !p.endsWith('/auth/v1/token') && !/rpc\/(get_project_progress|platform_is_admin)$/.test(p))
const token = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY)

/** Tabelas do banco do aparelho, lidas sem o app. */
const banco = (page: Page) => page.evaluate(() => new Promise<{ cache: { key: string; user_id: string }[]; outbox: unknown[] }>((resolve, reject) => {
  const open = indexedDB.open('obra360-offline')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const db = open.result
    if (!db.objectStoreNames.contains('cache')) { db.close(); resolve({ cache: [], outbox: [] }); return }
    const tx = db.transaction(['cache', 'outbox'])
    const c = tx.objectStore('cache').getAll()
    const o = tx.objectStore('outbox').getAll()
    tx.oncomplete = () => { db.close(); resolve({ cache: c.result.map(({ key, user_id }) => ({ key, user_id })), outbox: o.result }) }
  }
}))
const gravarNoBanco = (page: Page, tabela: 'cache' | 'outbox', linhas: unknown[]) => page.evaluate(([t, l]) => new Promise<void>((resolve, reject) => {
  const open = indexedDB.open('obra360-offline')
  open.onsuccess = () => {
    const tx = open.result.transaction(t as string, 'readwrite')
    for (const linha of l as unknown[]) tx.objectStore(t as string).put(linha)
    tx.oncomplete = () => { open.result.close(); resolve() }
    tx.onerror = () => reject(tx.error)
  }
}), [tabela, linhas] as const)
const pendente = { op_id: '01900000-0000-7000-8000-000000000001', type: 'progress_entry.create', payload: { nodeId: NO, percent: 40, source: 'field' }, user_id: A,
  org_id: ORG, project_id: OBRA, label: 'Progresso: DEMONSTRATIVO → 40%', target_id: NO, created_at_device: new Date().toISOString(), attempts: 0,
  status: 'pending', next_attempt_at: 0, last_error: null }

const faixa = (page: Page) => page.getByTestId('faixa-somente-leitura')
const servico = (page: Page) => page.getByRole('button', { name: SERVICO, exact: true })

/** Com rede: A abre a EAP e o RDO (as cópias ficam no aparelho). Depois: fila com 1 item, login vencido e a rede do caso. */
async function preparar(context: BrowserContext, page: Page, m: Modo, venceuHaS = 60) {
  await simular(context)
  await page.goto('/boot-guard.css')
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [KEY, JSON.stringify(sessao(A))] as const)
  await page.goto(`${base}/rdo`)
  await expect(page.getByLabel('Ocorrências')).toHaveValue(NOTA)
  await page.goto(`${base}/eap`)
  await expect(servico(page)).toBeVisible()
  await expect.poll(async () => (await banco(page)).cache.length).toBeGreaterThanOrEqual(4)
  await page.goto('/boot-guard.css')
  await gravarNoBanco(page, 'outbox', [pendente])
  await page.evaluate(([k, s, v]) => { localStorage.setItem(k, s); localStorage.setItem('zz-modo', v); localStorage.removeItem('zz-pedidos') },
    [KEY, JSON.stringify(sessao(A, venceuHaS)), m] as const)
  // Sem isto, um preparo que já enviou a fila pareceria perda do app.
  expect((await banco(page)).outbox).toEqual([pendente])
}

test('L1 sem rede e login vencido: EAP, RDO e Qualidade abrem com a faixa', async ({ context, page }) => {
  await preparar(context, page, 'corte')
  for (const [tela, pronto] of [['eap', servico(page)], ['rdo', page.getByLabel('Ocorrências')], ['qualidade', page.getByText(/não tem cópia neste aparelho/)]] as const) {
    const inicio = Date.now()
    await page.goto(`${base}/${tela}`)
    await expect.soft(pronto, tela).toBeVisible({ timeout: 15_000 })
    await expect.soft(faixa(page), `faixa em ${tela}`).toContainText('só para leitura')
    await expect.soft(page, tela).toHaveURL(new RegExp(`/${tela}$`))
    if (tela === 'rdo') await expect.soft(pronto).toHaveValue(NOTA)
    log(tela, Date.now() - inicio, 'ms', 'sem rolagem lateral:', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.screenshot({ path: test.info().outputPath(`l1-${tela}.png`) })
  }
})

// Telas de campo e, além delas, as outras da equipe.
const TELAS = [`${base}/eap`, `${base}/rdo`, `${base}/qualidade`, base, `${base}/relatorios`, `${base}/avisos`, `${base}/responsabilidade-tecnica`, `${base}/auditoria`,
  `/org/${ORG}`, `/org/${ORG}/membros`, `/org/${ORG}/clientes`, `/org/${ORG}/obras/nova`, `/org/${ORG}/modelos-fvs`, `/org/${ORG}/exportar-dados`, '/perfil', '/criar-empresa']
for (const tela of TELAS) {
  test(`L2 nada é gravado nem enviado: ${tela.replace(base, '/obra').replace(`/org/${ORG}`, '/org')}`, async ({ context, page }) => {
    await preparar(context, page, 'corte')
    const antes = await banco(page)
    page.on('dialog', (d) => void d.accept())
    await page.goto(tela)
    await expect(faixa(page)).toBeVisible({ timeout: 15_000 })
    if (tela.endsWith('/eap')) await servico(page).click()
    await page.waitForTimeout(1000)
    const campos = page.locator('main').locator('input:enabled:visible, textarea:enabled:visible, select:enabled:visible')
    const nomes = await campos.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).labels?.[0]?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 40) || e.getAttribute('aria-label') || e.id || e.tagName))
    for (let i = 0; i < await campos.count(); i++) {
      const c = campos.nth(i)
      const tipo = await c.evaluate((e) => e.tagName === 'SELECT' ? 'select' : (e as HTMLInputElement).type)
      if (tipo === 'text' || tipo === 'textarea' || tipo === 'email') await c.fill('teste@example.com', { timeout: 1500 }).catch(() => undefined)
      else if (tipo === 'number') await c.fill('55', { timeout: 1500 }).catch(() => undefined)
      else if (tipo === 'checkbox') await c.click({ timeout: 1500 }).catch(() => undefined)
    }
    // Todos os botões ativos, vistos antes do primeiro clique; "Tentar de novo" recarrega a tela, então vai por último.
    const ativos = await Promise.all((await page.locator('main').locator('button:enabled:visible').elementHandles())
      .map(async (b) => ({ b, nome: ((await b.innerText()).trim() || await b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').slice(0, 40) })))
    ativos.sort((x, y) => Number(x.nome.startsWith('Tentar')) - Number(y.nome.startsWith('Tentar')))
    const clicados: string[] = []
    // Escolher ou fechar o item tiraria da tela os botões de gravação dele.
    for (const { b, nome } of ativos.filter((x) => !x.nome.includes(SERVICO) && x.nome !== 'Fechar item')) clicados.push(`${nome}${await b.click({ timeout: 1500 }).then(() => '', () => ' (não clicou)')}`)
    await page.waitForTimeout(500)
    log(tela.split('/').pop(), { camposEditaveis: nomes, botoesAtivos: clicados, gravacoes: await gravacoes(page) })
    await page.screenshot({ path: test.info().outputPath('l2.png'), fullPage: true })
    const depois = await banco(page)
    expect(depois.outbox).toEqual(antes.outbox)
    expect(depois.cache).toEqual(antes.cache)
    expect(await gravacoes(page)).toEqual([])
    // Trocar o dia e buscar são leitura. /criar-empresa fica como está (decisão do Planejamento): não envia nada.
    expect.soft(nomes.filter((n) => tela !== '/criar-empresa' && !/^(Data do RDO|Buscar por nome|Mostrar arquivados)/.test(n)), 'campos que aceitam digitação').toEqual([])
  })
}

for (const [nome, donos] of [['só de B', [B]], ['de A e de B', [A, B]], ['sem dono', [A, '']]] as const) {
  test(`L3 cópia ${nome} com o login vencido de A: vai para /entrar, sem mostrar nada`, async ({ context, page }) => {
    await preparar(context, page, 'corte')
    const linhas = (await banco(page)).cache
    await page.evaluate(() => new Promise<void>((r) => { const o = indexedDB.open('obra360-offline'); o.onsuccess = () => { const t = o.result.transaction('cache', 'readwrite'); t.objectStore('cache').clear(); t.oncomplete = () => { o.result.close(); r() } } }))
    const valor = { list: [], project: null, byNode: [] }
    await gravarNoBanco(page, 'cache', donos.flatMap((d) => linhas.map((l) => ({ key: l.key.replace(A, d || 'x'), user_id: d, value: valor, saved_at: new Date().toISOString() }))))
    await page.goto(`${base}/eap`)
    await expect(page).toHaveURL(/\/entrar/, { timeout: 20_000 })
    await expect(faixa(page)).toHaveCount(0)
    await expect(page.getByText('DEMONSTRATIVO')).toHaveCount(0)
    expect((await banco(page)).outbox).toEqual([pendente])
  })
}

test('L3b B entra em outra aba: a cópia de A some desta', async ({ context, page }) => {
  await preparar(context, page, 'corte')
  await page.goto(`${base}/eap`)
  await expect(servico(page)).toBeVisible({ timeout: 15_000 })
  const outra = await context.newPage()
  await outra.goto('/boot-guard.css')
  await outra.evaluate(([k, s]) => { localStorage.setItem(k, s); new BroadcastChannel(k).postMessage({ event: 'SIGNED_IN', session: JSON.parse(s) }) },
    [KEY, JSON.stringify(sessao(B))] as const)
  await expect(servico(page)).toHaveCount(0)
  await expect(faixa(page)).toHaveCount(0)
  await page.waitForTimeout(2000)
  const b = await banco(outra)
  log('donos depois:', b.cache.map((c) => c.user_id), 'fila:', b.outbox.length, page.url().replace(/[0-9a-f-]{36}/g, ':id'))
  expect(b.cache.filter((c) => c.user_id === A)).toEqual([])
  expect(b.outbox).toEqual([pendente])
})

test('L4 Sair no modo só leitura apaga a cópia e a sessão, e guarda a fila', async ({ context, page }) => {
  await preparar(context, page, 'corte')
  await page.goto(`${base}/eap`)
  await expect(servico(page)).toBeVisible({ timeout: 15_000 })
  const perguntas: string[] = []
  page.on('dialog', (d) => { perguntas.push(d.message()); void d.accept() })
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page).toHaveURL(/\/entrar/)
  const b = await banco(page)
  log({ perguntas, cache: b.cache.length, fila: b.outbox.length })
  expect(b.cache).toEqual([])
  expect(b.outbox).toEqual([pendente])
  expect(await token(page)).toBeNull()
  await page.goto(`${base}/eap`)
  await expect(page).toHaveURL(/\/entrar/)
  await expect(page.getByText(SERVICO)).toHaveCount(0)
})

test('L5 a rede volta e o servidor recusa a renovação: pede login e a fila fica intacta', async ({ context, page }) => {
  test.setTimeout(180_000)
  await preparar(context, page, 'corte')
  await page.goto(`${base}/eap`)
  await expect(servico(page)).toBeVisible({ timeout: 15_000 })
  const inicio = Date.now()
  await modo(page, 'recusa')
  await expect(page).toHaveURL(/\/entrar/, { timeout: 100_000 })
  log('pediu login em', Date.now() - inicio, 'ms', page.url())
  await expect(page.getByText(SERVICO)).toHaveCount(0)
  expect((await banco(page)).outbox).toEqual([pendente])
  expect(await gravacoes(page)).toEqual([])
})

test('L5b a rede volta e a renovação é aceita: sai do modo e a fila é enviada uma vez', async ({ context, page }) => {
  test.setTimeout(180_000)
  await preparar(context, page, 'corte')
  await page.goto(`${base}/eap`)
  await expect(servico(page)).toBeVisible({ timeout: 15_000 })
  const inicio = Date.now()
  await modo(page, 'ok')
  await expect(faixa(page)).toHaveCount(0, { timeout: 100_000 })
  await expect(servico(page)).toBeVisible()
  log('saiu do modo em', Date.now() - inicio, 'ms')
  await expect.poll(async () => (await banco(page)).outbox.length, { timeout: 15_000 }).toBe(0)
  expect((await gravacoes(page)).filter((p) => p.includes('update_service_progress'))).toHaveLength(1)
})

test('L6 rede lenta: a cópia aparece aos 3 s, sem gravar, e sai quando o servidor responde', async ({ context, page }) => {
  await preparar(context, page, 'lenta')
  const inicio = Date.now()
  await page.goto(`${base}/eap`)
  await expect(servico(page)).toBeVisible({ timeout: 15_000 })
  const apareceu = Date.now() - inicio
  log('cópia em', apareceu, 'ms')
  await expect(faixa(page)).toContainText('Verificando conexão')
  await servico(page).click()
  await expect(page.getByRole('button', { name: /Salvar progresso/i })).toBeDisabled()
  expect((await banco(page)).outbox).toEqual([pendente])
  expect(await gravacoes(page)).toEqual([])
  expect(apareceu).toBeGreaterThan(2500)
  expect(apareceu).toBeLessThan(5500)
  await modo(page, 'ok')
  await expect(faixa(page)).toHaveCount(0, { timeout: 30_000 })
  await expect(servico(page)).toBeVisible()
})

test('L6b rede lenta e depois recusa: pede login e a fila fica intacta', async ({ context, page }) => {
  await preparar(context, page, 'lenta')
  await page.goto(`${base}/eap`)
  await expect(faixa(page)).toContainText('Verificando conexão', { timeout: 15_000 })
  await modo(page, 'recusa')
  await expect(page).toHaveURL(/\/entrar/, { timeout: 30_000 })
  await expect(page.getByText(SERVICO)).toHaveCount(0)
  expect((await banco(page)).outbox).toEqual([pendente])
  expect(await gravacoes(page)).toEqual([])
})

test('L6c aparelho diz que há rede, mas a API não responde: cópia só para leitura', async ({ context, page }) => {
  await preparar(context, page, 'semalcance')
  const inicio = Date.now()
  await page.goto(`${base}/rdo`)
  await expect(page.getByLabel('Ocorrências')).toHaveValue(NOTA, { timeout: 15_000 })
  log('cópia em', Date.now() - inicio, 'ms')
  await expect(faixa(page)).toBeVisible()
  expect(await gravacoes(page)).toEqual([])
})

test('L7 login vencido há 8 dias: a cópia não abre e sai do aparelho; a fila fica', async ({ context, page }) => {
  await preparar(context, page, 'corte', 8 * 86_400)
  await page.goto(`${base}/eap`)
  await expect(page).toHaveURL(/\/entrar/, { timeout: 20_000 })
  await expect(page.getByText(SERVICO)).toHaveCount(0)
  const b = await banco(page)
  expect(b.cache).toEqual([])
  expect(b.outbox).toEqual([pendente])
})

test('L8 EAP no modo só leitura: campo travado, e destravado quando a rede volta', async ({ context, page }) => {
  test.setTimeout(180_000)
  await preparar(context, page, 'corte')
  await page.goto(`${base}/eap`)
  await servico(page).click()
  const campo = page.getByLabel(/obrigatória para suspende/)
  await expect(campo).toBeDisabled()
  await modo(page, 'ok')
  await expect(faixa(page)).toHaveCount(0, { timeout: 100_000 })
  await servico(page).click()
  await expect(campo).toBeEnabled()
})

/** Como `preparar`, mas a rede cai de verdade: nem os arquivos do app vêm do servidor, só do service worker. */
async function semRedeDeVerdade(context: BrowserContext, page: Page) {
  await preparar(context, page, 'corte')
  await page.goto('/entrar')
  await waitForControlled(page)
  await context.setOffline(true)
  await page.close()
  return context.newPage()
}

test('L9 aparelho sem rede de verdade e login vencido: o app abre pelo service worker, só para leitura; a rede volta e a recusa pede login', async ({ context, page }) => {
  test.setTimeout(180_000)
  const p = await semRedeDeVerdade(context, page)
  for (const [nome, path] of [['raiz', '/'], ['eap', `${base}/eap`], ['rdo', `${base}/rdo`], ['qualidade', `${base}/qualidade`]] as const) {
    await p.goto(path)
    await expect(faixa(p), nome).toBeVisible({ timeout: 20_000 })
    if (nome === 'eap') await expect(servico(p)).toBeVisible()
    if (nome === 'rdo') await expect(p.getByLabel('Ocorrências')).toHaveValue(NOTA)
  }
  expect(await gravacoes(p)).toEqual([])
  expect((await banco(p)).outbox).toEqual([pendente])
  await context.setOffline(false)
  await modo(p, 'recusa')
  await p.waitForURL(/\/entrar/, { timeout: 100_000 })
  const { cache, outbox } = await banco(p)
  log({ cache, fila: outbox.length })
  expect(outbox).toEqual([pendente])
  expect(await gravacoes(p)).toEqual([])
})

test('L10 aparelho sem rede de verdade e login vencido: Sair apaga a cópia e abre a entrada', async ({ context, page }) => {
  test.setTimeout(180_000)
  const p = await semRedeDeVerdade(context, page)
  await p.goto(`${base}/eap`)
  await expect(servico(p)).toBeVisible({ timeout: 20_000 })
  p.on('dialog', (d) => void d.accept())
  await p.getByRole('button', { name: 'Sair' }).click()
  await p.waitForURL(/\/entrar/, { timeout: 30_000 })
  await expect(p.getByRole('heading', { name: 'Entrar' })).toBeVisible()
  expect(await token(p)).toBeNull()
  const { cache, outbox } = await banco(p)
  expect(cache).toEqual([])
  expect(outbox).toEqual([pendente])
  await p.goto(`${base}/eap`)
  await p.waitForURL(/\/entrar/, { timeout: 30_000 })
  await expect(p.getByText(SERVICO)).toHaveCount(0)
})
