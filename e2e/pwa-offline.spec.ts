// PWA-01 A2 e A3: o app abre sem rede depois do primeiro acesso e carrega chunk de rota nunca visitada.
import { expect, test, type Page } from '@playwright/test'
import { addUser, admin, fieldScenario, signIn } from './support'
import { PWA_URL, waitForControlled } from './pwa-support'

test.use({ baseURL: PWA_URL })

async function setProgress(page: Page, value: string) {
  await page.getByLabel(/Percentual executado/).first().fill(value)
  await page.getByRole('button', { name: /Salvar progresso/i }).click()
}

test('A2: reabre sem rede com a mesma contagem de pendentes e a EAP do aparelho', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  const eap = `/org/${s.orgId}/obras/${s.projectId}/eap`

  await page.goto(eap)
  // Antes de abrir o serviço: esperar o controle pode recarregar a página.
  await waitForControlled(page)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await setProgress(page, '40')
  await expect(page.getByText('Progresso salvo.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Salvar progresso/i })).toBeEnabled()

  await context.setOffline(true)
  await setProgress(page, '60')
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')

  // Fecha a aba e abre outra, ainda sem rede: o shell vem do precache.
  await page.close()
  const home = await context.newPage()
  await home.goto('/')
  await expect(home.getByRole('link', { name: 'Obra360' })).toBeVisible()
  await expect(home.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')

  await home.goto(eap)
  await expect(home.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
  await expect(home.getByText(/Mostrando a EAP salva no aparelho/)).toBeVisible()
})

test('A3: rota de RDO nunca visitada carrega sem rede (chunk do precache)', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await waitForControlled(page)

  const chunkErrors: string[] = []
  page.on('pageerror', (e) => chunkErrors.push(e.message))
  await context.setOffline(true)
  // Navegação dentro da SPA: o import() do chunk do RDO sai do precache.
  await page.evaluate((path) => {
    history.pushState({}, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, `/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await expect(page.getByRole('link', { name: 'Voltar à obra' })).toBeVisible()
  expect(chunkErrors.filter((m) => /dynamically imported|Failed to fetch/i.test(m))).toEqual([])

  // Abertura direta (nova navegação) da mesma rota também funciona.
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/rdo`)
  await expect(page.getByRole('link', { name: 'Voltar à obra' })).toBeVisible()
})

test('OFFLINE-03 B1 e B9: do ícone, sem rede, chega ao RDO e à EAP, volta à obra e envia uma vez ao reconectar', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  const base = `/org/${s.orgId}/obras/${s.projectId}`
  await page.goto(`${base}/rdo`)
  await waitForControlled(page)
  await expect(page.getByLabel('Clima · Manhã')).toBeVisible()
  await page.goto(`${base}/eap`)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await setProgress(page, '40')
  await expect(page.getByText('Progresso salvo.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Salvar progresso/i })).toBeEnabled()
  await context.setOffline(true)
  await setProgress(page, '60')
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')

  await page.close()
  const home = await context.newPage()
  await home.goto('/')
  await expect(home.getByRole('heading', { name: 'Obras guardadas neste aparelho' })).toBeVisible()
  await home.getByRole('link', { name: /^RDO da obra/ }).click()
  await expect(home.getByLabel('Clima · Manhã')).toBeVisible()

  await home.getByRole('link', { name: 'Voltar à obra' }).click()
  await expect(home.getByRole('heading', { name: 'Obra guardada neste aparelho' })).toBeVisible()
  await expect(home.locator('form')).toHaveCount(0)
  await home.getByRole('link', { name: /^EAP \(serviços da obra\)/ }).click()
  await expect(home.getByText(/Mostrando a EAP salva no aparelho/)).toBeVisible()

  await context.setOffline(false)
  await expect(home.getByTestId('sync-indicator')).toContainText('Tudo enviado')
  const { data, error } = await admin().from('progress_entries').select('percent_after')
    .eq('wbs_node_id', s.nodeId).order('created_at')
  expect(error).toBeNull()
  expect(data?.map((e) => Number(e.percent_after))).toEqual([40, 60])
})

test('OFFLINE-03 B7: cliente sem rede não ganha banco local nem obra guardada', async ({ context, page }) => {
  const staff = await fieldScenario()
  await signIn(context, await addUser(staff, 'client'))
  await page.goto('/')
  await expect(page).toHaveURL(/\/portal\/obras/)
  await waitForControlled(page)
  await context.setOffline(true)
  await page.goto('/')
  await expect(page.getByText('Nenhuma obra guardada neste aparelho.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Obras guardadas neste aparelho' })).toHaveCount(0)
  const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))
  expect(dbs).not.toContain('obra360-offline')
})
