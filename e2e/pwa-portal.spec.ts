// PWA-01 A8: o portal do cliente não guarda dados no aparelho (só o código do app, do precache).
import { expect, test } from '@playwright/test'
import { addUser, fieldScenario, signIn } from './support'
import { cacheUrls, PWA_URL, waitForControlled } from './pwa-support'

test.use({ baseURL: PWA_URL })

test('A8: depois de usar o portal não há banco local nem cache de API ou imagem', async ({ context, page }) => {
  const staff = await fieldScenario()
  const client = await addUser(staff, 'client')
  await signIn(context, client)

  await page.goto('/portal/obras')
  await expect(page.getByRole('heading').first()).toBeVisible()
  await waitForControlled(page)
  await page.goto(`/portal/obras/${staff.projectId}`)
  await expect(page.getByRole('heading').first()).toBeVisible()
  await page.waitForLoadState('networkidle')

  // O portal não abre nem cria o banco offline (fila e cache são só da equipe).
  const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))
  expect(dbs).not.toContain('obra360-offline')

  const urls = await cacheUrls(page)
  expect(urls.length).toBeGreaterThan(0)
  for (const u of urls) {
    expect(new URL(u).origin, u).toBe(PWA_URL)
    expect(u).not.toMatch(/token=|\/storage\/v1\/|\/rest\/v1\/|\/auth\/v1\/|\.(jpe?g|webp)(\?|$)/)
  }
})
