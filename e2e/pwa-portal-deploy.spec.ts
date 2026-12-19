// PWA-01 A13 (ADR-0016): portal depois de um deploy. Service worker do build A, servidor só com o build B e sem tocar em
// "Atualizar": o portal segue funcionando na versão A, porque os chunks dele estão no precache.
import { existsSync, readdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { addUser, fieldScenario, signIn } from './support'
import { buildNextVersion, checkForUpdate, hasWaitingWorker, PWA_URL, serveBuilds, waitForControlled } from './pwa-support'

test.use({ baseURL: PWA_URL })

const NEXT = 'dist-e2e-portal-b'

test.beforeAll(() => {
  test.setTimeout(300_000)
  buildNextVersion(NEXT, 'Obra360 N+1')
  // As telas abertas abaixo precisam ter outro nome no build B; senão o teste não simularia um deploy.
  for (const view of ['PortalProjectsView', 'PortalGalleryView', 'PortalFooter']) {
    const file = readdirSync('dist/assets').find((f) => f.startsWith(view) && f.endsWith('.js'))
    expect(file, view).toBeTruthy()
    expect(existsSync(`${NEXT}/assets/${file}`), view).toBe(false)
  }
})

for (const entry of ['direto', 'pela raiz', 'aba aberta'] as const) {
  test(`A13: portal após deploy, sem atualizar (${entry})`, async ({ context, page }) => {
    test.setTimeout(120_000)
    const server = await serveBuilds(Number(process.env.E2E_PWA_DEPLOY_PORT ?? 5186), 'dist')
    const missing: string[] = []
    page.on('response', (r) => { if (r.status() === 404) missing.push(new URL(r.url()).pathname) })
    try {
      const staff = await fieldScenario()
      await signIn(context, await addUser(staff, 'client'))
      const project = `/portal/obras/${staff.projectId}`
      await page.goto(`${server.url}${project}`)
      await waitForControlled(page)
      await expect(page.getByRole('link', { name: /Fotos/ }).first()).toBeVisible()

      server.use(NEXT)
      await checkForUpdate(page)
      await expect.poll(() => hasWaitingWorker(page), { timeout: 15_000 }).toBe(true)

      if (entry === 'aba aberta') {
        await page.getByRole('link', { name: /Fotos/ }).first().click()
        await expect(page).toHaveURL(`${server.url}${project}/fotos`)
        await expect(page.getByRole('heading', { name: 'Galeria de fotos', level: 1 })).toBeVisible()
      } else {
        await page.goto(`${server.url}${entry === 'direto' ? '/portal' : '/'}`)
        await expect(page).toHaveURL(`${server.url}/portal/obras`)
        await expect(page.locator(`a[href="${project}"]`).first()).toBeVisible()
      }
      // O rodapé (responsabilidades e canal do titular, US-33) baixa sob demanda: também vem do precache.
      await expect(page.locator('.portal-legal-footer').getByRole('link', { name: 'lgpd@example.com' })).toBeVisible()
      // Ainda na versão A, com o aviso da nova, e nenhum arquivo pedido ao servidor novo em vão.
      await expect(page).toHaveTitle('Obra360')
      await expect(page.getByRole('status').filter({ hasText: 'Nova versão disponível' })).toBeVisible()
      expect(missing).toEqual([])
    } finally {
      await server.close()
    }
  })
}
