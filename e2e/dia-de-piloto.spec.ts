// Um dia de piloto do começo ao fim, em tela de celular (360x640), com três pessoas de verdade no banco: o colaborador
// registra progresso e fotos sem internet e a fila envia; o RT confere o RDO do dia, fecha, mostra uma foto ao cliente,
// publica a fotografia do progresso e um aviso; o cliente vê no portal só o que foi publicado. Cada teste do #182,
// do portal, do RDO e das fotos cobre uma parte; aqui está só a costura entre os papéis. Dados DEMONSTRATIVOS.
import { expect, test, type Page } from '@playwright/test'
import { addUser, admin, fieldScenario, signIn, userClient } from './support'
import { createDemoJpeg } from './portal-scenario'

const PHONE = { width: 360, height: 640 }
test.use({ viewport: PHONE })

const saoPauloToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())

/** Navegação da própria SPA, sem recarregar: sem rede, o código da tela só existe na página que já a abriu com rede. */
async function spaPush(page: Page, to: string) {
  await page.evaluate((path) => {
    const app = (document.querySelector('#app') as unknown as { __vue_app__: { config: { globalProperties: {
      $router: { push(path: string): Promise<unknown> } } } } }).__vue_app__
    return app.config.globalProperties.$router.push(path)
  }, to)
}

test('dia de piloto: campo sem internet, RT fecha e publica, cliente vê só o publicado', async ({ browser, context, page }) => {
  test.setTimeout(90_000)
  const collaborator = await fieldScenario()
  const { orgId, projectId, nodeId } = collaborator
  const engineer = await addUser(collaborator, 'engineer')
  // O RT do piloto pode publicar ao cliente (permissão do membro, como o administrador dá em "Equipe e clientes").
  await admin().from('organization_members').update({ can_publish: true, can_validate: true })
    .eq('organization_id', orgId).eq('profile_id', engineer.userId).throwOnError()
  const client = await addUser(collaborator, 'client')
  const date = saoPauloToday()
  const rdoPath = `/org/${orgId}/obras/${projectId}/rdo?date=${date}`
  const eapPath = `/org/${orgId}/obras/${projectId}/eap`

  // ---- Colaborador: abre RDO e EAP com internet (guarda a cópia) e depois trabalha sem internet.
  await signIn(context, collaborator)
  await page.goto(rdoPath)
  await expect(page.getByLabel('Serviço da EAP')).toBeVisible()
  const [first, second] = [await createDemoJpeg(page, 'Foto 1 DEMONSTRATIVA'), await createDemoJpeg(page, 'Foto 2 DEMONSTRATIVA')]
  await spaPush(page, eapPath)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
  await context.setOffline(true)

  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await page.getByLabel(/Percentual executado/).first().fill('60')
  await page.getByRole('button', { name: /Salvar progresso/i }).click()
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')

  await spaPush(page, rdoPath)
  await expect(page.getByLabel('Serviço da EAP')).toBeVisible()
  await page.getByLabel('Clima · Manhã').selectOption('sun')
  await page.getByLabel('Clima · Tarde').selectOption('cloud')
  await page.getByLabel('Condição de trabalho · Manhã').selectOption({ label: 'Praticável' })
  await page.getByLabel('Condição de trabalho · Tarde').selectOption({ label: 'Praticável' })
  await page.getByRole('button', { name: 'Adicionar função' }).click()
  await page.getByLabel('Função', { exact: true }).fill('Equipe DEMONSTRATIVA')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByLabel('Serviço da EAP').selectOption({ label: 'Alvenaria DEMONSTRATIVO' })
  await page.getByRole('button', { name: 'Adicionar serviço' }).click()
  await page.getByLabel('Observação do serviço').fill('Eixo A DEMONSTRATIVO')
  await page.getByTestId(`foto-rapida-${nodeId}`).setInputFiles({ name: 'foto-1.jpg', mimeType: 'image/jpeg', buffer: first })
  await expect(page.getByTestId('rdo-fotos')).toContainText('1 foto(s)')
  await page.getByTestId(`foto-rapida-${nodeId}`).setInputFiles({ name: 'foto-2.jpg', mimeType: 'image/jpeg', buffer: second })
  await expect(page.getByTestId('rdo-fotos')).toContainText('2 foto(s)')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText(/Rascunho salvo neste aparelho/)).toBeVisible()
  await expect(page.getByTestId('sync-indicator')).toContainText(/\d+ itens salvos no aparelho/)

  // ---- Volta a internet: a fila envia tudo, sem repetir.
  await context.setOffline(false)
  await page.evaluate("window.dispatchEvent(new Event('online'))")
  await expect(page.getByTestId('sync-indicator')).toContainText('Tudo enviado', { timeout: 60_000 })
  const { data: entries } = await admin().from('progress_entries').select('percent_after').eq('wbs_node_id', nodeId)
  expect(entries?.map((e) => Number(e.percent_after))).toEqual([60])
  const { data: photos } = await admin().from('attachments').select('upload_status')
    .eq('project_id', projectId).eq('kind', 'photo')
  expect(photos?.map((p) => p.upload_status)).toEqual(['complete', 'complete'])

  // ---- RT: confere o RDO do dia, fecha, mostra uma foto ao cliente, publica a fotografia do progresso e um aviso.
  const staff = await browser.newContext({ viewport: PHONE })
  await signIn(staff, engineer)
  const rt = await staff.newPage()
  rt.on('dialog', (d) => void d.accept())
  await rt.goto(rdoPath)
  await expect(rt.getByLabel('Função', { exact: true })).toHaveValue('Equipe DEMONSTRATIVA')
  await expect(rt.getByLabel('Observação do serviço')).toHaveValue('Eixo A DEMONSTRATIVO')
  await expect(rt.getByTestId('rdo-fotos')).toContainText('2 foto(s)')
  await rt.getByRole('button', { name: 'Fechar RDO' }).click()
  await expect(rt.getByRole('heading', { name: 'RDO fechado' })).toBeVisible({ timeout: 30_000 })

  await rt.goto(eapPath)
  await rt.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  await expect(rt.locator('dt', { hasText: /^Físico$/ }).locator('xpath=following-sibling::dd[1]')).toHaveText('60%')
  // Só uma das duas fotos fica visível ao cliente; a outra é interna.
  await rt.getByRole('button', { name: /^Mostrar ao cliente: foto/ }).first().click()
  await expect(rt.getByRole('button', { name: /^Ocultar do cliente: foto/ })).toHaveCount(1)
  await expect(rt.getByRole('button', { name: /^Mostrar ao cliente: foto/ })).toHaveCount(1)
  await rt.getByRole('button', { name: 'Mostrar ao cliente: serviço Alvenaria DEMONSTRATIVO' }).click()
  await expect(rt.getByText('Item visível ao cliente na próxima fotografia publicada.')).toBeVisible()
  await rt.getByRole('button', { name: 'Registrar fotografia agora' }).click()
  await expect(rt.getByText('Fotografia registrada.')).toBeVisible()
  await rt.getByRole('button', { name: 'Publicar ao cliente' }).click()
  await expect(rt.getByText('Fotografia publicada para o cliente.')).toBeVisible()

  await rt.goto(`/org/${orgId}/obras/${projectId}/avisos`)
  await rt.getByLabel('Título').fill('Alvenaria do eixo A avançou DEMONSTRATIVO')
  await rt.getByLabel('Texto ao cliente').fill('A alvenaria chegou a 60%. Texto DEMONSTRATIVO.')
  await rt.getByLabel('Publicar agora').check()
  await rt.getByRole('button', { name: 'Publicar agora' }).click()
  await rt.getByRole('alertdialog').getByRole('button', { name: 'Publicar agora' }).click()
  await expect(rt.getByText('Aviso publicado no portal.')).toBeVisible()

  // ---- Cliente: vê o progresso, a foto e o aviso publicados; não vê o que ficou interno.
  const clientContext = await browser.newContext({ viewport: PHONE })
  await signIn(clientContext, client)
  const portal = await clientContext.newPage()
  await portal.goto(`/portal/obras/${projectId}`)
  await expect(portal.getByRole('progressbar', { name: 'Avanço físico publicado da obra' }))
    .toHaveAttribute('aria-valuenow', '60', { timeout: 20_000 })
  await portal.goto(`/portal/obras/${projectId}/fotos`)
  await expect(portal.getByRole('heading', { name: 'Galeria de fotos' })).toBeVisible()
  await expect.poll(() => portal.locator('img.portal-photo-thumb').evaluateAll((imgs) =>
    imgs.filter((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0).length),
  { timeout: 20_000 }).toBe(1)
  await portal.goto(`/portal/obras/${projectId}/atualizacoes`)
  await expect(portal.getByText('Alvenaria do eixo A avançou DEMONSTRATIVO')).toBeVisible({ timeout: 20_000 })
  await expect(portal.getByText('Equipe DEMONSTRATIVA')).toHaveCount(0)

  const asClient = await userClient(client)
  const { data: gallery, error: galleryError } = await asClient.rpc('portal_list_project_photos', { p_project: projectId })
  expect(galleryError).toBeNull()
  expect(gallery).toHaveLength(1)
  // O RDO e as fotos dele são internos: a RLS não entrega nada ao cliente.
  const { data: internal } = await asClient.from('daily_report_photos').select('attachment_id').eq('project_id', projectId)
  expect(internal ?? []).toEqual([])
})
