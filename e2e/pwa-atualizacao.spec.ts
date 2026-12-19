// PWA-01 A5 e A6: nova versão sob controle da pessoa. O "build N+1" é simulado trocando um caractere do
// /sw.js servido (o navegador vê bytes diferentes e instala um service worker novo, que fica esperando).
import { copyFileSync, existsSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { addUser, fieldScenario, signIn } from './support'
import { buildNextVersion, checkForUpdate, demoJpeg, hasWaitingWorker, outboxSnapshot, publishNewServiceWorker, PWA_URL,
  serveBuilds, waitForControlled } from './pwa-support'

test.use({ baseURL: PWA_URL })

let restore: (() => void) | undefined
test.afterEach(() => { restore?.(); restore = undefined })

async function setProgress(page: Page, value: string) {
  await page.getByLabel(/Percentual executado/).first().fill(value)
  await page.getByRole('button', { name: /Salvar progresso/i }).click()
}

test('A5: sem pendências, Atualizar recarrega já na versão nova', async ({ page }) => {
  await page.goto('/')
  await waitForControlled(page)
  expect(await hasWaitingWorker(page)).toBe(false)

  restore = publishNewServiceWorker()
  await checkForUpdate(page)
  await expect(page.getByRole('status').filter({ hasText: 'Nova versão disponível' })).toBeVisible()
  // A versão N segue em uso até a pessoa tocar: a N+1 fica esperando.
  expect(await hasWaitingWorker(page)).toBe(true)

  await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Nova versão disponível' })).toBeHidden()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await expect.poll(() => hasWaitingWorker(page)).toBe(false)
})

test('A6: com 2 itens na fila pede confirmação; cancelar não muda, confirmar atualiza e a fila fica com 2', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  // Antes de abrir o serviço: esperar o controle pode recarregar a página.
  await waitForControlled(page)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await setProgress(page, '30')
  await expect(page.getByText('Progresso salvo.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Salvar progresso/i })).toBeEnabled()

  await context.setOffline(true)
  await setProgress(page, '50')
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
  await setProgress(page, '70')
  await expect(page.getByTestId('sync-indicator')).toContainText('2 itens salvos no aparelho')

  // A nova versão é buscada com a rede do servidor local, não com a internet: libera só o /sw.js.
  // Bloqueia a API antes de voltar a rede: o evento online dispara o envio da fila na hora.
  await page.route(/127\.0\.0\.1:\d+\/(rest|auth)\//, (route) => route.abort('internetdisconnected'))
  await context.setOffline(false)
  restore = publishNewServiceWorker()
  await checkForUpdate(page)
  const banner = page.getByRole('status').filter({ hasText: 'Nova versão disponível' })
  await expect(banner).toBeVisible()

  await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
  const question = page.getByRole('alertdialog')
  await expect(question).toContainText('Há 2 itens ainda não enviados')
  await expect(page.getByRole('button', { name: 'Atualizar agora' })).toBeFocused()
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(question).toBeHidden()
  await expect(banner).toBeVisible()
  expect(await hasWaitingWorker(page)).toBe(true)

  await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
  await page.getByRole('button', { name: 'Atualizar agora' }).click()
  await expect.poll(() => hasWaitingWorker(page), { timeout: 15_000 }).toBe(false)
  await expect(page.getByTestId('sync-indicator')).toContainText('2 itens salvos no aparelho')
})

test('A11: deploy real (2º build): a fila sai igual da atualização, com ids, conteúdo e anexos intactos', async ({ context, page }) => {
  test.setTimeout(300_000)
  // Build N = dist/ (o do webServer); build N+1 = outro nome do app, logo outros hashes e outro precache.
  buildNextVersion('dist-e2e-n1', 'Obra360 N+1')
  const server = await serveBuilds(Number(process.env.E2E_PWA_DEPLOY_PORT ?? 5186), 'dist')
  try {
    const s = await fieldScenario()
    await signIn(context, s)
    await page.goto(`${server.url}/org/${s.orgId}/obras/${s.projectId}/eap`)
    await waitForControlled(page)
    await expect(page).toHaveTitle('Obra360')
    await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()

    // Sem rede: um progresso e uma foto (com arquivos) ficam na fila.
    await context.setOffline(true)
    await setProgress(page, '45')
    await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
    await page.getByTestId(`foto-rapida-${s.nodeId}`).setInputFiles(await demoJpeg(page, 'DEMO-N'))
    await expect(page.getByText(/Foto salva no aparelho/)).toBeVisible()
    await expect(page.getByTestId('sync-indicator')).toContainText('2 itens salvos no aparelho')
    const before = await outboxSnapshot(page)
    expect(before.outbox).toHaveLength(2)
    // A foto tem bytes guardados (variantes), comparados por tamanho e SHA-256 depois da atualização.
    expect(JSON.stringify(before)).toMatch(/"sha256":"[0-9a-f]{64}"/)

    // Deploy: o servidor passa a servir o build N+1. A API segue bloqueada para a fila não ser enviada.
    await page.route(/127\.0\.0\.1:\d+\/(rest|auth|functions)\//, (route) => route.abort('internetdisconnected'))
    await context.setOffline(false)
    server.use('dist-e2e-n1')
    await checkForUpdate(page)
    await expect(page.getByRole('status').filter({ hasText: 'Nova versão disponível' })).toBeVisible()
    await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
    await expect(page.getByRole('alertdialog')).toContainText('Há 2 itens ainda não enviados')
    await page.getByRole('button', { name: 'Atualizar agora' }).click()

    // Recarregou no build novo, controlado pelo service worker novo.
    await expect(page).toHaveTitle('Obra360 N+1', { timeout: 15_000 })
    await expect.poll(() => hasWaitingWorker(page)).toBe(false)
    const scripts = await page.evaluate(() => [...document.scripts].map((el) => el.src).filter(Boolean))
    expect(scripts.some((src) => !existsSync(`dist${new URL(src).pathname}`))).toBe(true)

    // Mesmos itens: ids, conteúdo e anexos (tamanho, tipo e SHA-256 dos arquivos).
    await expect(page.getByTestId('sync-indicator')).toContainText('2 itens salvos no aparelho')
    expect(await outboxSnapshot(page)).toEqual(before)
  } finally {
    await server.close()
  }
})

test('A14: volta de versão com o sw.js de desligamento: a versão anterior abre da rede e a fila fica intacta', async ({ context, page }) => {
  test.setTimeout(300_000)
  // Os passos do roteiro: build sem PWA, como o da versão anterior, e o /sw.js de desligamento copiado para ele.
  buildNextVersion('dist-e2e-volta', 'Obra360 anterior', ['--config', 'e2e/sem-pwa.config.ts'])
  expect(existsSync('dist-e2e-volta/sw.js')).toBe(false)
  copyFileSync('scripts/sw-desligamento.js', 'dist-e2e-volta/sw.js')
  const server = await serveBuilds(Number(process.env.E2E_PWA_DEPLOY_PORT ?? 5186), 'dist')
  try {
    const s = await fieldScenario()
    await signIn(context, s)
    await page.goto(`${server.url}/org/${s.orgId}/obras/${s.projectId}/eap`)
    await waitForControlled(page)
    await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
    await context.setOffline(true)
    await setProgress(page, '45')
    await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
    const before = await outboxSnapshot(page)

    await page.route(/127\.0\.0\.1:\d+\/(rest|auth|functions)\//, (route) => route.abort('internetdisconnected'))
    await context.setOffline(false)
    server.use('dist-e2e-volta')
    // Sem tocar em "Atualizar": o desligamento ativa sozinho, e a aba sem edição aberta recarrega na versão anterior.
    await page.evaluate(() => { void navigator.serviceWorker.ready.then((r) => r.update()).catch(() => undefined) })
    await expect(page).toHaveTitle('Obra360 anterior', { timeout: 20_000 })
    await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
    expect(await outboxSnapshot(page)).toEqual(before)
    await page.reload()
    await expect(page).toHaveTitle('Obra360 anterior')
    await expect.poll(() => page.evaluate(async () => ({
      controlled: !!navigator.serviceWorker.controller,
      registrations: (await navigator.serviceWorker.getRegistrations()).length,
      caches: (await caches.keys()).length,
    }))).toEqual({ controlled: false, registrations: 0, caches: 0 })
    expect(await outboxSnapshot(page)).toEqual(before)
  } finally {
    await server.close()
  }
})

test('A15: outra aba atualiza: o relatório aberto por link e a EAP com a unidade digitada não recarregam', async ({ context, page }) => {
  const s = await addUser(await fieldScenario(), 'engineer') // só quem gerencia inclui item na EAP
  await signIn(context, s)
  await page.goto('/')
  await waitForControlled(page)

  const token = 'a'.repeat(64)
  const report = await context.newPage()
  await report.goto(`/relatorio#${token}`)
  await expect(report).toHaveURL(/\/relatorio$/)
  const wbs = await context.newPage()
  await wbs.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  const unit = wbs.getByLabel('Unidade (opcional)')
  await unit.fill('m²')

  restore = publishNewServiceWorker()
  await checkForUpdate(page)
  await page.getByRole('button', { name: 'Atualizar', exact: true }).click()

  await expect(report.getByText('abra de novo o link do relatório')).toBeVisible()
  await expect(wbs.getByText('Salve o que está editando')).toBeVisible()
  await expect(unit).toHaveValue('m²')
  // O link segue na memória da aba: o pedido sai com o token.
  const asked = report.waitForRequest((r) => !!r.postData()?.includes(token))
  await report.getByRole('button', { name: 'Acessar relatório' }).click()
  await asked
})

test('A16: aba antiga com edição aberta depois de um deploy: aviso de tela que não baixou, e nada se perde antes da escolha', async ({ browser }) => {
  test.setTimeout(300_000)
  buildNextVersion('dist-e2e-n1', 'Obra360 N+1')
  const server = await serveBuilds(Number(process.env.E2E_PWA_DEPLOY_PORT ?? 5186), 'dist')
  // Sem service worker (1ª visita ou navegador que o recusa): os arquivos da versão antiga já não existem no servidor.
  const context = await browser.newContext({ serviceWorkers: 'block' })
  try {
    const page = await context.newPage()
    const s = await fieldScenario()
    await signIn(context, s)
    await page.goto(`${server.url}/org/${s.orgId}/obras/${s.projectId}/rdo`)
    const note = page.getByLabel('Ocorrências')
    await note.fill('Chuva DEMONSTRATIVO')
    server.use('dist-e2e-n1')

    const missing: string[] = []
    page.on('response', (r) => { if (r.status() === 404) missing.push(r.url()) })
    const asked: string[] = []
    page.on('dialog', (dialog) => {
      asked.push(dialog.type())
      // Aceita trocar de tela (a outra não baixa) e desiste de recarregar.
      void (dialog.type() === 'beforeunload' ? dialog.dismiss() : dialog.accept())
    })
    await page.getByRole('link', { name: 'Meu perfil' }).click()
    const reload = page.getByRole('button', { name: 'Recarregar a página' })
    await expect(reload).toBeVisible()
    expect(missing.length).toBeGreaterThan(0)
    await expect(note).toHaveValue('Chuva DEMONSTRATIVO')

    await reload.click()
    await expect.poll(() => asked).toEqual(['confirm', 'beforeunload'])
    await expect(note).toHaveValue('Chuva DEMONSTRATIVO')
    await expect(page).toHaveTitle('Obra360')
  } finally {
    await context.close()
    await server.close()
  }
})
