// Uso em celular no canteiro (360x640): alvos de toque da lista de obras.
import { expect, test } from '@playwright/test'
import { fieldScenario, signIn } from './support'

test('lista de obras: o link da obra tem 44 px de altura e a largura da coluna', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto(`/org/${s.orgId}`)
  const link = page.locator(`a[href="/org/${s.orgId}/obras/${s.projectId}"]`).first()
  await expect(link).toBeVisible()
  const box = await link.boundingBox()
  const column = await link.locator('xpath=..').boundingBox()
  expect(box!.height).toBeGreaterThanOrEqual(44)
  expect(Math.round(box!.width)).toBe(Math.round(column!.width))
})
