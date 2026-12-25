// US-12 / plano de testes §4 itens 1, 2 e 7: progresso salvo sem rede, fila intacta ao reabrir, envio sem duplicar.
import { expect, test, type Page } from '@playwright/test'
import { addUser, admin, fieldScenario, signIn, type FieldScenario } from './support'

const API = /127\.0\.0\.1:\d+\/(rest|auth)\//

/** Itens ainda na fila do aparelho (IndexedDB). */
const queuedCount = () => new Promise<number>((resolve, reject) => {
  const open = indexedDB.open('obra360-offline')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const count = open.result.transaction('outbox').objectStore('outbox').count()
    count.onerror = () => reject(count.error)
    count.onsuccess = () => { open.result.close(); resolve(count.result) }
  }
})

async function openWbs(page: Page, s: FieldScenario) {
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
}

async function setProgress(page: Page, value: string) {
  await page.getByLabel(/Percentual executado/).first().fill(value)
  await page.getByRole('button', { name: /Salvar progresso/i }).click()
}

test('progresso offline fica no aparelho e é enviado uma vez ao voltar a rede', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)

  // Online: grava 40% e guarda a EAP no aparelho.
  await openWbs(page, s)
  await setProgress(page, '40')
  await expect(page.getByText('Progresso salvo.')).toBeVisible()
  // O aviso sai antes de a tela recarregar; digitar antes disso teria o campo sobrescrito pelo valor gravado.
  await expect(page.getByRole('button', { name: /Salvar progresso/i })).toBeEnabled()

  // Sem rede: 60% fica salvo no aparelho, com indicador.
  await context.setOffline(true)
  await setProgress(page, '60')
  await expect(page.getByText(/guardado neste aparelho/)).toBeVisible()
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
  await expect(page.getByText('salvo no aparelho', { exact: true })).toBeVisible()
  // O campo mostra o valor da fila, não o do cache: um segundo lançamento compara com 60%.
  await expect(page.getByLabel(/Percentual executado/).first()).toHaveValue('60')

  // Fecha a aba. Reabre com o servidor fora do ar: fila intacta e EAP vinda do aparelho.
  await page.close()
  await context.setOffline(false)
  const reopened = await context.newPage()
  await reopened.route(API, (route) => route.abort('internetdisconnected'))
  await reopened.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(reopened.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
  await expect(reopened.getByText(/Mostrando a EAP salva no aparelho/)).toBeVisible()

  // Rede de volta: a fila envia sozinha (evento online) e o servidor tem um lançamento só de 60%.
  await reopened.unroute(API)
  await reopened.evaluate("window.dispatchEvent(new Event('online'))")
  await expect(reopened.getByTestId('sync-indicator')).toContainText('Tudo enviado')
  // A tela sai da cópia do aparelho sozinha e "Tudo enviado" some depois de alguns segundos.
  await expect(reopened.getByText(/Mostrando a EAP salva no aparelho/)).toBeHidden()
  await expect(reopened.getByText('salvo no aparelho', { exact: true })).toBeHidden()
  await expect(reopened.getByTestId('sync-indicator')).toBeHidden({ timeout: 15_000 })
  // O avanço físico da obra (um serviço só) acompanha o lançamento enviado.
  await expect(reopened.locator('dt', { hasText: /^Físico$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText('60%')

  const { data, error } = await admin().from('progress_entries').select('percent_after, client_entry_id')
    .eq('wbs_node_id', s.nodeId).order('created_at')
  expect(error).toBeNull()
  expect(data?.map((e) => Number(e.percent_after))).toEqual([40, 60])
  expect(new Set(data?.map((e) => e.client_entry_id)).size).toBe(2)
})

test('equipe com envio pendente abre o app pela tela inicial: o item sai uma vez só', async ({ context, page }) => {
  const s = await fieldScenario()
  // Segunda empresa: a pessoa fica em "/" (com uma só, o app segue direto para ela).
  const other = await fieldScenario()
  await admin().from('organization_members').insert({ organization_id: other.orgId, profile_id: s.userId,
    role: 'collaborator', created_by: other.userId }).throwOnError()
  await signIn(context, s)
  await openWbs(page, s)
  await context.setOffline(true)
  await setProgress(page, '60')
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')
  await page.close()
  await context.setOffline(false)

  const reopened = await context.newPage()
  const sent: string[] = []
  reopened.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/rpc/update_service_progress')) sent.push(r.postDataJSON().p_client_entry_id)
  })
  await reopened.goto('/')
  const saved = async () => (await admin().from('progress_entries').select('percent_after').eq('wbs_node_id', s.nodeId))
    .data?.map((e) => Number(e.percent_after))
  await expect.poll(saved).toEqual([60])
  await expect(reopened).toHaveURL(/:\d+\/$/)
  // O servidor grava antes de o aparelho tirar o item da fila: recarregar nesse intervalo reenviaria (mesmo op_id).
  await expect.poll(() => reopened.evaluate(queuedCount)).toBe(0)
  // Abrir de novo não reenvia: o item saiu da fila.
  await reopened.reload()
  await expect(reopened.getByText(/Construtora .* \(DEMONSTRATIVO\)/).first()).toBeVisible()
  await reopened.waitForLoadState('networkidle')
  expect(sent).toHaveLength(1)
  expect(await saved()).toEqual([60])
})

test('resposta perdida depois de o servidor gravar: reenvia o mesmo identificador e grava uma vez só', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await openWbs(page, s)
  const sent: string[] = []
  await page.route(/\/rpc\/update_service_progress/, async (route) => {
    sent.push(route.request().postDataJSON().p_client_entry_id)
    const response = await route.fetch()
    if (sent.length === 1) await route.abort('connectionreset')
    else await route.fulfill({ response })
  })
  await setProgress(page, '60')
  await expect.poll(() => sent.length).toBe(2)
  await expect.poll(() => page.evaluate(queuedCount)).toBe(0)
  expect(sent[1]).toBe(sent[0])
  const { data, error } = await admin().from('progress_entries').select('percent_after').eq('wbs_node_id', s.nodeId)
  expect(error).toBeNull()
  expect(data?.map((e) => Number(e.percent_after))).toEqual([60])
})

test('sessão expirada sem rede não apaga a fila', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await openWbs(page, s)
  await context.setOffline(true)
  await setProgress(page, '25')
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')

  // Volta a rede, mas o servidor recusa o token (sessão expirada). O evento "online" dispara o envio.
  await page.route(/\/rest\/v1\/rpc\/update_service_progress/, (route) =>
    route.fulfill({ status: 401, contentType: 'application/json',
      body: JSON.stringify({ code: 'PGRST303', message: 'JWT expired', details: null, hint: null }) }))
  await context.setOffline(false)
  await expect(page.getByTestId('sync-indicator')).toContainText('Sua sessão expirou')
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')

  // Login renovado: envia.
  await page.unroute(/\/rest\/v1\/rpc\/update_service_progress/)
  await page.getByRole('button', { name: 'Enviar agora' }).click()
  await expect(page.getByTestId('sync-indicator')).toContainText('Tudo enviado')
})

test('servidor fora do ar (503) mantém o envio na fila', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await openWbs(page, s)
  await page.route(/\/rest\/v1\/rpc\/update_service_progress/, (route) =>
    route.fulfill({ status: 503, contentType: 'text/html', body: '<html>Service Unavailable</html>' }))
  await setProgress(page, '30')
  await expect(page.getByText(/guardado neste aparelho/)).toBeVisible()
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')

  await page.unroute(/\/rest\/v1\/rpc\/update_service_progress/)
  await page.getByRole('button', { name: 'Enviar agora' }).click()
  await expect(page.getByTestId('sync-indicator')).toContainText('Tudo enviado')
  const { data } = await admin().from('progress_entries').select('percent_after').eq('wbs_node_id', s.nodeId)
  expect(data?.map((e) => Number(e.percent_after))).toEqual([30])
})

test('sem rede, ações só online da EAP ficam desabilitadas e progresso continua', async ({ context, page }) => {
  const s = await addUser(await fieldScenario(), 'engineer')
  await signIn(context, s)
  await openWbs(page, s)
  await expect(page.getByRole('button', { name: 'Duplicar', exact: true })).toBeEnabled()

  await context.setOffline(true)
  await expect(page.getByTestId('precisa-internet')).toBeVisible()
  for (const name of ['Duplicar', 'Salvar peso', 'Inativar', 'Subir uma posição', 'Salvar nome e local']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeDisabled()
  }
  await expect(page.getByRole('button', { name: /Registrar fotografia agora/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Incluir', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: /Salvar progresso/i })).toBeEnabled()
  await setProgress(page, '30')
  await expect(page.getByText(/guardado neste aparelho/)).toBeVisible()

  await context.setOffline(false)
  await expect(page.getByTestId('precisa-internet')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Duplicar', exact: true })).toBeEnabled()
})
