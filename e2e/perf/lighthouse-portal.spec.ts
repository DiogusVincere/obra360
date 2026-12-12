// PERF-01/03: Lighthouse mobile em 2 páginas do portal, com o cliente DEMONSTRATIVO já logado (mediana de 3 rodadas).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium, expect, test } from '@playwright/test'
import { createPortalScenario } from '../portal-scenario'
import { signIn } from '../support'
import { lighthouseTable, report } from './lighthouse'

test.setTimeout(900_000)

test('Lighthouse mobile do portal logado (só reporta)', async ({ baseURL }) => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lighthouse-portal-'))
  // Playwright entra como o cliente num perfil persistente e fecha: a sessão fica gravada no localStorage do perfil.
  const context = await chromium.launchPersistentContext(profile)
  const page = context.pages()[0] ?? await context.newPage()
  await page.goto(baseURL as string)
  const s = await createPortalScenario(page)
  await signIn(context, s.clientA1)
  const targets: Array<[string, string, string | RegExp]> = [
    ['lista-de-obras', '/portal/obras', /Obra A1 .* DEMONSTRATIVO/],
    ['resumo-da-obra', `/portal/obras/${s.projectA1Id}`, 'Estacas conferidas pelo engenheiro DEMONSTRATIVO'],
  ]
  for (const [, route, text] of targets) {
    await page.goto(route)
    await expect(page.getByText(text).first()).toBeVisible()
  }
  await context.close()
  report('Lighthouse do portal (mobile, build de produção)',
    await lighthouseTable(baseURL as string, profile, targets.map(([name, route]) => [name, route])))
})
