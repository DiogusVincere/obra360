// ADR-0016: portal depois de um deploy, com o service worker do build A, servidor só com o build B e sem tocar em
// "Atualizar". DIAGNÓSTICO: compara o estado atual com (a) portal no precache e (b) /portal sempre à rede, mudando só o
// sw.js de uma cópia do build A.
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { expect, test } from '@playwright/test'
import { addUser, fieldScenario, signIn } from './support'
import { buildNextVersion, checkForUpdate, hasWaitingWorker, PWA_URL, serveBuilds, waitForControlled } from './pwa-support'

test.use({ baseURL: PWA_URL })

const NEXT = 'dist-e2e-portal-b'
const portalFiles = () => readdirSync('dist/assets').filter((f) => f.startsWith('Portal'))

const VARIANTS: Record<string, (sw: string) => string> = {
  atual: (sw) => sw,
  'a-precache': (sw) => sw.replace('precacheAndRoute([', () =>
    `precacheAndRoute([${portalFiles().map((f) => `{url:"assets/${f}",revision:null},`).join('')}`),
  'b-rede': (sw) => sw.replace('denylist:[', () => 'denylist:[/^\\/portal(\\/|$)/,'),
}

test.beforeAll(() => {
  test.setTimeout(300_000)
  buildNextVersion(NEXT, 'Obra360 N+1')
  const size = (files: string[]) => files.map((f) => readFileSync(`dist/assets/${f}`))
    .reduce((sum, b) => ({ raw: sum.raw + b.length, gzip: sum.gzip + gzipSync(b).length }), { raw: 0, gzip: 0 })
  console.log('PORTAL', portalFiles().length, size(portalFiles()), 'TODOS', size(readdirSync('dist/assets')))
  // Sem chunk do portal com hash diferente o teste não simularia um deploy.
  expect(portalFiles().some((f) => f.endsWith('.js') && !existsSync(`${NEXT}/assets/${f}`))).toBe(true)
})

for (const [variant, change] of Object.entries(VARIANTS)) {
  for (const entry of ['direto', 'pela raiz', 'aba aberta']) {
    test(`portal após deploy [${variant}] ${entry}`, async ({ context, page }) => {
      test.setTimeout(120_000)
      const dir = `dist-e2e-portal-${variant}`
      cpSync('dist', dir, { recursive: true })
      const sw = readFileSync(`${dir}/sw.js`, 'utf8')
      const changed = change(sw)
      expect(changed !== sw).toBe(variant !== 'atual')
      writeFileSync(`${dir}/sw.js`, changed)

      const server = await serveBuilds(Number(process.env.E2E_PWA_DEPLOY_PORT ?? 5186), dir)
      const missing: string[] = []
      page.on('response', (r) => { if (r.status() === 404) missing.push(new URL(r.url()).pathname) })
      try {
        const staff = await fieldScenario()
        await signIn(context, await addUser(staff, 'client'))
        await page.goto(`${server.url}/portal/obras/${staff.projectId}`)
        await waitForControlled(page)
        await expect(page.getByRole('heading').first()).toBeVisible()

        server.use(NEXT)
        await checkForUpdate(page)
        await expect.poll(() => hasWaitingWorker(page), { timeout: 15_000 }).toBe(true)

        if (entry === 'direto') await page.goto(`${server.url}/portal`)
        if (entry === 'pela raiz') await page.goto(`${server.url}/`)
        if (entry === 'aba aberta') await page.getByRole('link', { name: /Fotos/ }).first().click()
        // Tempo para a recarga única de chunk velho acontecer antes de olhar a tela.
        await page.waitForTimeout(4_000)
        console.log(`RESULTADO [${variant}] ${entry}`, JSON.stringify({ url: new URL(page.url()).pathname, missing,
          title: await page.title(), text: (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 160) }))
        await expect(page.getByRole('heading').first()).toBeVisible()
      } finally {
        await server.close()
      }
    })
  }
}
