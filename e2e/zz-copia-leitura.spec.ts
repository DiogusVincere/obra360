// DESCARTÁVEL: cópia de leitura da EAP contra as limpezas de sessão. API toda simulada: não usa o banco. Não mergear.
import { expect, test, type BrowserContext, type Page } from '@playwright/test'

test.use({ baseURL: `http://localhost:${process.env.E2E_PWA_PORT ?? 5184}` })

const ORG = '00000000-0000-4000-8000-0000000000aa'
const OBRA = '00000000-0000-4000-8000-0000000000bb'
const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const KEY = `sb-${new URL(process.env.E2E_SUPABASE_URL as string).hostname.split('.')[0]}-auth-token`
const EAP = `/org/${ORG}/obras/${OBRA}/eap`

function sessao(id: string) {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const parte = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
  const user = { id, aud: 'authenticated', role: 'authenticated', email: `${id.slice(-1)}@example.com`, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
  return { access_token: `${parte({ alg: 'HS256', typ: 'JWT' })}.${parte({ sub: id, role: 'authenticated', exp })}.x`,
    refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: exp, user }
}

/**
 * Simula a API e segura as leituras da EAP até terminar a limpeza de número `zz-limpezas` desta página
 * (1 = a da abertura; 2 = a do Sair ou da troca de conta). `zz-registro` guarda a ordem do que aconteceu.
 */
async function preparar(context: BrowserContext) {
  // Chromium se passando por Safari: o Dexie muda de caminho ao abrir o banco.
  if (process.env.COMO_SAFARI) await context.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgentData', { value: undefined })
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' })
  })
  await context.addInitScript(({ org, obra }) => {
    const anotar = (o: string) => localStorage.setItem('zz-registro', `${localStorage.getItem('zz-registro') ?? ''}${o};`)
    let limpezas = 0
    const espera: (() => void)[] = []
    const remover = Storage.prototype.removeItem
    Storage.prototype.removeItem = function (k: string) {
      const tinha = this.getItem(k) !== null
      remover.call(this, k)
      if (k !== 'obra360:limpeza-cache-pendente' || !tinha) return
      anotar(`limpeza${++limpezas}`)
      if (limpezas === Number(localStorage.getItem('zz-limpezas'))) espera.splice(0).forEach((f) => f())
    }
    // Gravação vista na hora: uma limpeza posterior apagaria o rastro e esconderia a falha.
    const gravar = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof gravar>) {
      if (this.name === 'cache') anotar(`gravou ${(args[0] as { key: string }).key}`)
      return gravar.apply(this, args)
    }
    // A limpeza da abertura começa por aqui: atrasada, ela sempre cai no meio da leitura (no aparelho, depende da sorte).
    const bancos = indexedDB.databases?.bind(indexedDB)
    // Só com o banco já criado (abrirPresa): no Safari o Dexie também espera esta chamada antes de criar o banco.
    if (bancos && localStorage.getItem('zz-limpezas')) indexedDB.databases = async () => {
      await new Promise((r) => setTimeout(r, 1000))
      return bancos()
    }
    window.addEventListener('pagehide', () => anotar('pagina-saiu'))

    const no = { id: '00000000-0000-4000-8000-0000000000cc', organization_id: org, project_id: obra, parent_id: null, name: 'Alvenaria DEMONSTRATIVO',
      kind: 'service', position: 0, weight: 1, percent: 10, executed_qty: null, planned_qty: null, unit: null, measurement_method: 'percent',
      status: 'in_progress', op_status: 'in_progress', quality_status: 'not_applicable', requires_inspection: false, visible_to_client: false,
      is_active: true, archived_at: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }
    const real = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const pedido = new Request(input instanceof Request ? input.clone() : input, init)
      const url = decodeURIComponent(pedido.url)
      if (!/\/(rest|auth|functions)\/v1\//.test(url)) return real(input, init)
      if (localStorage.getItem('zz-sem-rede')) throw new TypeError('Failed to fetch')
      const eap = url.includes('/wbs_nodes?') || url.includes('/projects?') || url.includes('/rpc/get_project_progress')
      if (eap && localStorage.getItem('zz-limpezas') && limpezas < Number(localStorage.getItem('zz-limpezas'))) {
        await new Promise<void>((solta) => { espera.push(solta) })
        anotar('leitura-respondeu')
      }
      // O Sair ainda espera o servidor: a página continua viva quando a leitura atrasada responde.
      if (url.includes('/auth/v1/logout')) { await new Promise((r) => setTimeout(r, 1500)); return new Response(null, { status: 204 }) }
      let corpo: unknown = []
      if (url.includes('/organization_members?')) corpo = [{ id: 'm', role: 'engineer', can_manage_users: false, status: 'active', organization_id: org,
        organizations: { id: org, name: 'Empresa DEMONSTRATIVO' } }]
      else if (url.includes('/projects?')) corpo = [{ id: obra, name: 'Obra DEMONSTRATIVO', status: 'in_progress', archived_at: null }]
      else if (url.includes('/wbs_nodes?')) corpo = [no]
      else if (url.includes('/rpc/get_project_progress')) corpo = [{ node_id: null, physical: 10, validated: 0, weights_defaulted: false },
        { node_id: no.id, physical: 10, validated: 0, weights_defaulted: false }]
      else if (url.includes('/rpc/platform_is_admin')) corpo = false
      const umSo = (pedido.headers.get('accept') ?? '').includes('pgrst.object') && Array.isArray(corpo)
      return new Response(JSON.stringify(umSo ? (corpo as unknown[])[0] ?? null : corpo), { headers: { 'content-type': 'application/json' } })
    }
  }, { org: ORG, obra: OBRA })
}

/** Donos das cópias guardadas no aparelho, com a tela de cada uma. */
const copias = (page: Page) => page.evaluate(() => new Promise<string[]>((resolve, reject) => {
  const open = indexedDB.open('obra360-offline')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const db = open.result
    if (!db.objectStoreNames.contains('cache')) { db.close(); resolve([]); return }
    const todas = db.transaction('cache').objectStore('cache').getAllKeys()
    todas.onsuccess = () => { db.close(); resolve(todas.result.map(String)) }
  }
}))
const registro = (page: Page) => page.evaluate(() => localStorage.getItem('zz-registro') ?? '')

/** Cópias de A gravadas depois da limpeza do Sair ou da troca de conta. */
const gravadasDepois = (ordem: string) => (ordem.split('limpeza2;')[1] ?? '').split(';').filter((o) => o.startsWith(`gravou ${A}`))

/** Abre a EAP como A, com a leitura presa até a limpeza `n`. */
async function abrirPresa(context: BrowserContext, page: Page, n: number) {
  await preparar(context)
  // Arquivo da mesma origem, sem o app: só para gravar a sessão antes da primeira abertura.
  await page.goto('/boot-guard.css')
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [KEY, JSON.stringify(sessao(A))] as const)
  // 1ª visita, sem segurar nada: cria o banco. A cópia dela sai, para só valer a da abertura seguinte.
  await page.goto(EAP)
  await expect.poll(() => copias(page)).toHaveLength(2)
  await page.goto('/boot-guard.css')
  await page.evaluate((limpezas) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('obra360-offline')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('cache', 'readwrite')
      tx.objectStore('cache').clear()
      tx.oncomplete = () => { open.result.close(); resolve() }
      tx.onerror = () => reject(tx.error)
    }
    localStorage.removeItem('zz-registro')
    localStorage.setItem('zz-limpezas', limpezas)
  }), String(n))
  await page.goto(EAP)
}

test('C1 mesma pessoa: a limpeza da abertura, no meio da leitura, não descarta a cópia', async ({ context, page }) => {
  await abrirPresa(context, page, 1)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  expect(await registro(page)).toMatch(/limpeza1;(leitura-respondeu;)+/)
  console.log('>> C1', await registro(page), await copias(page))
  expect((await copias(page)).sort()).toEqual([`${A}:wbs-access:${ORG}:${OBRA}`, `${A}:wbs-tree:${ORG}:${OBRA}`])
  await page.evaluate(() => { localStorage.setItem('zz-sem-rede', '1'); localStorage.removeItem('zz-limpezas') })
  await page.reload()
  await expect(page.getByText(/Mostrando a EAP salva no aparelho/)).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
})

test('C2 Sair no meio da leitura: a resposta atrasada de A não volta para o aparelho', async ({ context, page }) => {
  await abrirPresa(context, page, 2)
  await expect.poll(() => registro(page)).toContain('limpeza1;')
  await page.getByRole('button', { name: 'Sair' }).click()
  await page.waitForURL(/\/entrar/)
  const ordem = await registro(page)
  console.log('>> C2', ordem, await copias(page))
  expect(ordem).toMatch(/limpeza2;(leitura-respondeu;)+.*pagina-saiu;/)
  expect(gravadasDepois(ordem)).toEqual([])
  expect((await copias(page)).filter((k) => k.startsWith(A))).toEqual([])
})

test('C3 troca para B em outra aba, no meio da leitura: a resposta atrasada de A não volta para o aparelho', async ({ context, page }) => {
  await abrirPresa(context, page, 2)
  await expect.poll(() => registro(page)).toContain('limpeza1;')
  const outra = await context.newPage()
  await outra.goto('/boot-guard.css')
  const saiu = page.waitForEvent('framenavigated')
  // Mesma mensagem que o supabase-js manda às outras abas quando B entra.
  await outra.evaluate(([k, s]) => {
    localStorage.setItem(k, s)
    new BroadcastChannel(k).postMessage({ event: 'SIGNED_IN', session: JSON.parse(s) })
  }, [KEY, JSON.stringify(sessao(B))] as const)
  await saiu
  const ordem = await registro(outra)
  console.log('>> C3', ordem, await copias(outra))
  expect(ordem).toMatch(/limpeza2;(leitura-respondeu;)+.*pagina-saiu;/)
  expect(gravadasDepois(ordem)).toEqual([])
  expect((await copias(outra)).filter((k) => k.startsWith(A))).toEqual([])
})
