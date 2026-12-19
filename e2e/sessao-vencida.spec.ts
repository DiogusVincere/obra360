// Sessão encerrada sem "Sair" (refresh token inválido ao abrir o app): o cache de leitura do usuário sai do aparelho.
import { expect, test, type Page } from '@playwright/test'
import { PWA_URL, waitForControlled } from './pwa-support'
import { authStorageKey, fieldScenario, loginSession, signIn } from './support'

/** Quantos itens há no cache de leitura do banco offline (IndexedDB cru, sem o Dexie da página). */
const cacheCount = (page: Page) => page.evaluate(() => new Promise<number>((resolve, reject) => {
  const open = indexedDB.open('obra360-offline')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const db = open.result
    if (!db.objectStoreNames.contains('cache')) { db.close(); resolve(0); return }
    const req = db.transaction('cache').objectStore('cache').count()
    req.onsuccess = () => { db.close(); resolve(req.result) }
    req.onerror = () => reject(req.error)
  }
}))

test('sessão vencida com refresh inválido limpa o cache de leitura ao abrir o app', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await expect(page.getByRole('button', { name: 'Salvar rascunho' })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)

  // Token salvo vencido e refresh inválido: ao abrir, o Supabase descarta a sessão (SIGNED_OUT) antes do app montar.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token')) as string
    const saved = JSON.parse(localStorage.getItem(key) as string)
    localStorage.setItem(key, JSON.stringify({ ...saved, expires_at: 1, refresh_token: 'invalido-DEMONSTRATIVO' }))
  })
  await page.reload()
  await expect(page).toHaveURL(/\/entrar/)
  await expect.poll(() => cacheCount(page)).toBe(0)
})

test('sem rede com token vencido: o token fica guardado e o cache de quem está no campo é preservado', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await expect(page.getByRole('button', { name: 'Salvar rascunho' })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)
  const before = await cacheCount(page)

  // Token vencido, mas o refresh não chega ao servidor (rede de obra caiu): o supabase-js mantém o token guardado.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token')) as string
    const saved = JSON.parse(localStorage.getItem(key) as string)
    localStorage.setItem(key, JSON.stringify({ ...saved, expires_at: 1 }))
  })
  await page.route('**/auth/v1/token**', (route) => route.abort('internetdisconnected'))
  await page.reload()
  await page.waitForLoadState('networkidle')
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith('-auth-token')))).toBe(true)
  expect(await cacheCount(page)).toBe(before)
})

test('Sair sem rede: o cache de leitura do usuário sai do aparelho', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await expect(page.getByRole('button', { name: 'Salvar rascunho' })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)

  await context.setOffline(true)
  page.on('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: 'Sair' }).click()
  // Sem rede o Sair encerra a sessão neste aparelho e leva a /entrar. No servidor de desenvolvimento (sem service
  // worker) essa navegação cai na página de erro do navegador, onde o IndexedDB é negado: confere depois, com rede.
  // O token não é conferido aqui: o signIn dos E2E o grava de novo a cada carregamento (init script).
  await expect.poll(() => page.url()).not.toMatch(/\/rdo$/)
  await context.setOffline(false)
  await page.goto('/entrar')
  expect(await cacheCount(page)).toBe(0)
})

test('Sair sem rede e a página não troca (Safari): cache e token já saíram, e nada da conta anterior fica na tela', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await expect(page.getByRole('button', { name: 'Salvar rascunho' })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)

  // Resposta 204: a navegação não acontece e a página antiga fica, em qualquer navegador (no WebKit, basta faltar rede).
  const isEntry = (url: URL) => url.pathname === '/entrar'
  await page.route(isEntry, (route) => route.fulfill({ status: 204 }))
  await context.setOffline(true)
  page.on('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: 'Sair' }).click()
  const exit = page.getByText('Sessão encerrada.').last()
  await expect(exit).toBeVisible({ timeout: 25_000 })

  // Mesma página, sem recarga: a limpeza foi feita antes da navegação, não pela abertura seguinte.
  expect(await cacheCount(page)).toBe(0)
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith('-auth-token')))).toEqual([])
  await expect(page.getByText(s.email)).toHaveCount(0)
  await expect(page.getByText('Salvar rascunho')).toHaveCount(0)

  await context.setOffline(false)
  await page.unroute(isEntry)
  await page.getByRole('button', { name: 'Tentar novamente' }).click()
  await expect(exit).toHaveCount(0)
})

test('Sair sem rede com service worker: a entrada abre do aparelho, sem a tela de espera e sem dado da conta anterior', async ({ context, page }) => {
  const s = await fieldScenario()
  await page.goto(PWA_URL)
  await waitForControlled(page)
  // Sem o init script do signIn: ele gravaria o token de novo ao abrir /entrar.
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [authStorageKey(), await loginSession(s)] as const)
  await page.goto(`${PWA_URL}/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await expect(page.getByRole('button', { name: 'Salvar rascunho' })).toBeVisible()
  await expect.poll(() => cacheCount(page)).toBeGreaterThan(0)

  await context.setOffline(true)
  page.on('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page.getByLabel('E-mail')).toBeVisible({ timeout: 25_000 })
  await expect(page).toHaveURL(`${PWA_URL}/entrar`)
  await expect(page.getByText('Sessão encerrada.')).toHaveCount(0)
  await expect(page.getByText(s.email)).toHaveCount(0)
  expect(await cacheCount(page)).toBe(0)
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith('-auth-token')))).toEqual([])
})
