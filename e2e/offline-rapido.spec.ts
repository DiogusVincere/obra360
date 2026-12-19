// OFFLINE-02 (ADR-0003): sem rede, cada tela de campo mostra a cópia do aparelho em menos de 2 s, sem esperar as
// novas tentativas automáticas do postgrest-js em GET (1 s + 2 s + 4 s). Também: "Sair" com itens na fila antes de
// a fila offline carregar (pendência do #32).
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { fieldScenario, signIn, type FieldScenario } from './support'

const API = /127\.0\.0\.1:\d+\/(rest|auth|functions)\//
const LIMIT_MS = 2_000
// Conexão pendurada: tempo-limite de leitura com cópia no aparelho (2,5 s) + folga de montagem da tela.
const HUNG_LIMIT_MS = 4_000
const eapPath = (s: FieldScenario) => `/org/${s.orgId}/obras/${s.projectId}/eap`
const rdoPath = (s: FieldScenario) => `/org/${s.orgId}/obras/${s.projectId}/rdo`

/** Servidor inalcançável (rede do aparelho "ligada", mas sem resposta): abre a tela e mede da tela montada até a
 *  cópia do aparelho aparecer. É o caso que esperava as novas tentativas automáticas. */
async function unreachable(context: BrowserContext, path: string, cached: (page: Page) => Promise<void>,
  mode: 'cair' | 'pendurar' = 'cair') {
  const page = await context.newPage()
  // "cair": a requisição falha na hora. "pendurar": nunca responde (Wi-Fi sem internet, rede que descarta pacotes).
  await page.route(API, (route) => mode === 'cair' ? route.abort('internetdisconnected') : new Promise<void>(() => undefined))
  await page.goto(path)
  await expect(page.getByRole('link', { name: 'Voltar à obra' })).toBeVisible()
  const start = Date.now()
  await cached(page)
  const elapsed = Date.now() - start
  await page.close()
  return elapsed
}

/** Navegação da própria SPA (como um link interno), pelo roteador do app, sem recarregar a página. */
async function spaPush(page: Page, to: string) {
  await page.evaluate((path) => {
    const app = (document.querySelector('#app') as unknown as { __vue_app__: { config: { globalProperties: {
      $router: { push(path: string): Promise<unknown> } } } } }).__vue_app__
    return app.config.globalProperties.$router.push(path)
  }, to)
}

/** Aparelho sem rede (navigator.onLine falso): com o app já aberto, navega pela SPA para a tela e mede. */
async function offlineSpa(context: BrowserContext, from: string, path: string, cached: (page: Page) => Promise<void>) {
  const page = await context.newPage()
  // Sem service worker, o código da tela só existe na página que já a abriu com rede: abre o destino, vai para a
  // origem pela SPA (sem recarregar, o código continua na memória) e só então derruba a rede.
  await page.goto(path)
  await expect(page.getByRole('link', { name: 'Voltar à obra' })).toBeVisible()
  await spaPush(page, from)
  await expect(page).toHaveURL(new RegExp(`${from}$`))
  await expect(page.getByRole('link', { name: 'Voltar à obra' })).toBeVisible()
  await context.setOffline(true)
  const start = Date.now()
  await spaPush(page, path)
  await cached(page)
  const elapsed = Date.now() - start
  await context.setOffline(false)
  await page.close()
  return elapsed
}

test('sem rede, EAP e RDO mostram a cópia do aparelho em menos de 2 s', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  // Online: a EAP e o RDO (com efetivo salvo no servidor) ficam guardados no aparelho.
  await page.goto(eapPath(s))
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await page.goto(rdoPath(s))
  await page.getByRole('button', { name: 'Adicionar função' }).click()
  await page.getByLabel('Função', { exact: true }).fill('Equipe DEMONSTRATIVA')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText('Rascunho salvo.', { exact: true })).toBeVisible()
  await page.close()

  const eapCached = async (p: Page) => {
    await expect(p.getByText(/Mostrando a EAP salva no aparelho/)).toBeVisible({ timeout: 10_000 })
    await expect(p.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  }
  const rdoCached = async (p: Page) => {
    // Cópia do aparelho sempre com aviso e data, como na EAP (dado velho nunca aparece como atual).
    await expect(p.getByText(/Mostrando o RDO salvo no aparelho em/)).toBeVisible({ timeout: 10_000 })
    await expect(p.getByLabel('Função', { exact: true })).toHaveValue('Equipe DEMONSTRATIVA')
  }
  const results = {
    'servidor inalcançável': { EAP: await unreachable(context, eapPath(s), eapCached), RDO: await unreachable(context, rdoPath(s), rdoCached) },
    'aparelho sem rede': { EAP: await offlineSpa(context, rdoPath(s), eapPath(s), eapCached),
      RDO: await offlineSpa(context, eapPath(s), rdoPath(s), rdoCached) },
  }
  const times = Object.entries(results).map(([mode, r]) => `${mode}: EAP ${r.EAP} ms, RDO ${r.RDO} ms`)
  for (const [mode, r] of Object.entries(results)) {
    expect(r.EAP, `EAP (${mode})`).toBeLessThan(LIMIT_MS)
    expect(r.RDO, `RDO (${mode})`).toBeLessThan(LIMIT_MS)
  }
  console.log(`OFFLINE-02 tempo até a cópia do aparelho — ${times.join(' · ')}`)

  // Wi-Fi sem internet / conexão pendurada: o servidor não responde nunca. Com cópia no aparelho, a tela não espera
  // a requisição e mostra a cópia depois do tempo-limite de leitura (CACHE_READ_TIMEOUT_MS = 2,5 s).
  const hung = { EAP: await unreachable(context, eapPath(s), eapCached, 'pendurar'),
    RDO: await unreachable(context, rdoPath(s), rdoCached, 'pendurar') }
  console.log(`OFFLINE-02 conexão pendurada — EAP ${hung.EAP} ms, RDO ${hung.RDO} ms`)
  expect(hung.EAP).toBeLessThan(HUNG_LIMIT_MS)
  expect(hung.RDO).toBeLessThan(HUNG_LIMIT_MS)
})

test('navegador diz "sem rede" por engano: a cópia aparece e "Tentar de novo" busca o servidor', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  // Guarda a cópia com rede.
  await page.goto(eapPath(s))
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await page.close()
  // navigator.onLine falso com a rede funcionando (VPN, WebView): o app vai direto para a cópia.
  const p = await context.newPage()
  await p.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }))
  await p.goto(eapPath(s))
  const warning = p.getByText(/Mostrando a EAP salva no aparelho/)
  await expect(warning).toBeVisible()
  const server = p.waitForRequest(API)
  await p.getByRole('button', { name: 'Tentar de novo' }).click()
  await server
  await expect(warning).toBeHidden()
  await expect(p.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
})

/** Deixa 1 progresso na fila do aparelho (salvo sem rede) e fecha a aba. */
async function queueOneItem(context: BrowserContext, s: FieldScenario) {
  const page = await context.newPage()
  await page.goto(eapPath(s))
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await context.setOffline(true)
  await page.getByLabel(/Percentual executado/).first().fill('30')
  await page.getByRole('button', { name: /Salvar progresso/i }).click()
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
  await page.close()
  await context.setOffline(false)
}

/** Itens na fila (IndexedDB cru, sem o Dexie da página). */
const outboxCount = (page: Page) => page.evaluate(() => new Promise<number>((resolve, reject) => {
  const open = indexedDB.open('obra360-offline')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const req = open.result.transaction('outbox').objectStore('outbox').count()
    req.onsuccess = () => { open.result.close(); resolve(req.result) }
    req.onerror = () => reject(req.error)
  }
}))

test('Sair com item na fila antes de a fila offline ligar: o aviso mostra a contagem certa e a fila fica', async ({ context }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await queueOneItem(context, s)

  // Nova aba sem rede para a API e com o boot da fila bloqueado: a fila nunca liga nesta aba.
  const page = await context.newPage()
  await page.route(API, (route) => route.abort('internetdisconnected'))
  await page.route(/\/(src\/features\/offline\/boot\.ts|assets\/boot-)/, (route) => route.abort('failed'))
  await page.goto(`/org/${s.orgId}`)
  const message = new Promise<string>((resolve) => page.once('dialog', (d) => { resolve(d.message()); void d.accept() }))
  await page.getByRole('button', { name: 'Sair' }).click()
  expect(await message).toContain('Há 1 item ainda não enviado. Ele fica guardado neste aparelho')
  expect(await outboxCount(page)).toBe(1)
})

test('Sair sem o Dexie disponível (chunk indisponível): pergunta mesmo sem conseguir contar a fila', async ({ context }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await queueOneItem(context, s)

  const page = await context.newPage()
  await page.route(API, (route) => route.abort('internetdisconnected'))
  await page.route(/\/(node_modules\/\.vite\/deps\/dexie|src\/features\/offline\/db\.ts|assets\/db-)/, (route) => route.abort('failed'))
  await page.goto(`/org/${s.orgId}`)
  const message = new Promise<string>((resolve) => page.once('dialog', (d) => { resolve(d.message()); void d.dismiss() }))
  await page.getByRole('button', { name: 'Sair' }).click()
  expect(await message).toContain('Não foi possível conferir se há itens ainda não enviados')
  // Cancelou: continua logado, e a fila segue intacta.
  await expect(page.getByRole('button', { name: 'Sair' })).toBeEnabled()
  expect(await outboxCount(page)).toBe(1)
})

test('Sair em outra aba: a EAP aberta sai da tela da conta que saiu (vai a /entrar)', async ({ context }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  const eap = await context.newPage()
  await eap.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  const service = eap.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })
  await expect(service).toBeVisible()

  // A aba é recarregada em /entrar (#36). O signIn dos E2E grava o token de novo a cada carregamento, então a aba pode
  // voltar logada logo depois: o que se confere é que ela saiu da tela antiga.
  const left = eap.waitForURL(/\/entrar/, { waitUntil: 'commit', timeout: 15_000 })
  const other = await context.newPage()
  other.on('dialog', (d) => void d.accept())
  await other.goto(`/org/${s.orgId}`)
  await other.getByRole('button', { name: 'Sair' }).click()
  await expect(other).toHaveURL(/\/entrar/)

  await left
})
