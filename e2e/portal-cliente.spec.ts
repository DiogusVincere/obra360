// Brief G-02 (Fase B) — E2E do Portal do Cliente (US-18, US-19, US-20, WCAG 2.1 AA).
// Cobre: isolamento Cliente A1 × Obra A2 por URL direta (resposta neutra "Obra não encontrada"),
// ocultação de itens não publicados (snapshot, EAP, fotos, linha do tempo, documentos),
// @axe-core/playwright com 0 violações serious/critical (marca escura e marca clara) e navegação por teclado.
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createPortalScenario } from './portal-scenario'
import { admin, magicLink, requestLink, signIn, userClient } from './support'

async function expectNoSevereAxeViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  const severe = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  expect(severe, `Violações WCAG serious/critical em ${label}:\n${JSON.stringify(severe, null, 2)}`).toEqual([])
}

test('isolamento: cliente A1 não acessa obra A2 por URL direta e recebe resposta neutra', async ({ context, page }) => {
  const s = await createPortalScenario(page)
  await signIn(context, s.clientA1)

  await page.goto('/portal/obras')
  await expect(page.getByRole('heading', { name: /Olá, Ana/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Obra A1 .* DEMONSTRATIVO/ })).toBeVisible()
  await expect(page.getByText('Obra A2 Secreta')).toHaveCount(0)

  // URL direta para Obra A2 (de outro cliente) -> "Obra não encontrada", sem revelar existência.
  await page.goto(`/portal/obras/${s.projectA2Id}`)
  await expect(page.getByRole('heading', { name: 'Obra não encontrada' })).toBeVisible()
  await expect(page.getByText('Obra A2 Secreta')).toHaveCount(0)
  await expect(page.getByText(/Acesso negado/i)).toHaveCount(0)

  // URL inexistente e URL malformada exibem a mesma tela neutra.
  await page.goto('/portal/obras/00000000-0000-7000-8000-999999999999')
  await expect(page.getByRole('heading', { name: 'Obra não encontrada' })).toBeVisible()

  await page.goto('/portal/obras/id-invalido')
  await expect(page.getByRole('heading', { name: 'Obra não encontrada' })).toBeVisible()

  // PERF-03: capas antecipadas (modo covers da project-photo) seguem as mesmas regras: só a obra do próprio cliente.
  const client = await userClient(s.clientA1)
  const covers = async (body: object) => {
    const { data, error } = await client.functions.invoke<{ covers: { attachmentId: string; path: string }[] }>(
      'project-photo', { body: { covers: true, ...body } })
    expect(error).toBeNull()
    return data?.covers ?? []
  }
  const own = await covers({ projectId: s.projectA1Id })
  expect(own).toHaveLength(1)
  expect(own[0]?.path).toMatch(/^\/storage\/v1\/object\/sign\/org-files\/.+\/thumb\?token=/)
  expect(await covers({ projectId: s.projectA2Id })).toEqual([])
  expect((await covers({})).map((c) => c.attachmentId)).toEqual(own.map((c) => c.attachmentId))
})

test('itens não publicados não aparecem em resumo, etapas, galeria, linha do tempo e documentos', async ({ context, page }) => {
  const s = await createPortalScenario(page)
  await signIn(context, s.clientA1)

  // Resumo: 50% publicado (nunca 66,7% ao vivo nem snapshot não publicado).
  await page.goto(`/portal/obras/${s.projectA1Id}`)
  await expect(page.getByRole('progressbar', { name: 'Avanço físico publicado da obra' })).toHaveAttribute('aria-valuenow', '50')
  await expect(page.getByText('Estacas conferidas pelo engenheiro DEMONSTRATIVO')).toBeVisible()
  await expect(page.getByText('Rascunho Interno Secreto DEMONSTRATIVO')).toHaveCount(0)

  // Etapas: somente nós visíveis do snapshot publicado.
  await page.goto(`/portal/obras/${s.projectA1Id}/etapas`)
  await expect(page.getByRole('heading', { name: 'Etapas da obra' })).toBeVisible()
  await expect(page.getByText('Estacas ocultas DEMONSTRATIVO')).toBeVisible()
  await expect(page.getByText('Alvenaria visível DEMONSTRATIVO')).toBeVisible()
  await expect(page.getByText('Serviço Interno Secreto DEMONSTRATIVO')).toHaveCount(0)
  await expect(page.getByText('Grupo Interno Oculto DEMONSTRATIVO')).toHaveCount(0)

  // Filtro "Serviços ocultos" nas etapas.
  await page.getByRole('button', { name: 'Serviços ocultos' }).click()
  await expect(page.getByText('Estacas ocultas DEMONSTRATIVO')).toBeVisible()
  await expect(page.getByText('Alvenaria visível DEMONSTRATIVO')).toHaveCount(0)

  // Galeria: na carga inicial usa somente variante thumb; foto interna não aparece; filtro serviços ocultos funciona.
  const variantsRequested: string[] = []
  await page.route(/\/functions\/v1\/project-photo/, async (route) => {
    try {
      const body = route.request().postDataJSON() as { variant?: string } | null
      if (body?.variant) variantsRequested.push(body.variant)
    } catch {
      // ignora preflight ou corpo não JSON
    }
    await route.continue()
  })

  await page.goto(`/portal/obras/${s.projectA1Id}/fotos`)
  await expect(page.getByRole('heading', { name: 'Galeria de fotos' })).toBeVisible()
  await expect(page.getByText('Armadura das estacas DEMONSTRATIVO')).toBeVisible()
  await expect(page.getByText('Paredes externas DEMONSTRATIVO')).toBeVisible()
  await expect(page.getByText('Foto Interna Secreta DEMONSTRATIVO')).toHaveCount(0)
  // As duas fotos exibidas carregam de verdade: sem isso, as recusas acima passariam com a galeria sem imagem.
  await expect.poll(() => page.locator('img.portal-photo-thumb').evaluateAll((imgs) =>
    imgs.filter((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0).length)).toBe(2)
  expect(variantsRequested.filter((v) => v === 'thumb').length).toBeGreaterThanOrEqual(2)
  expect(variantsRequested).not.toContain('display')
  expect(variantsRequested).not.toContain('original')

  await page.getByRole('button', { name: /Serviços ocultos \(1\)/ }).click()
  await expect(page.getByText('Armadura das estacas DEMONSTRATIVO')).toBeVisible()
  await expect(page.getByText('Paredes externas DEMONSTRATIVO')).toHaveCount(0)

  // Linha do tempo: somente atualizações publicadas.
  await page.goto(`/portal/obras/${s.projectA1Id}/atualizacoes`)
  await expect(page.getByText('Estacas conferidas pelo engenheiro DEMONSTRATIVO')).toBeVisible()
  await expect(page.getByText('Rascunho Interno Secreto DEMONSTRATIVO')).toHaveCount(0)

  // Documentos: somente documento publicado e nota obrigatória de ART/RRT/TRT.
  await page.goto(`/portal/obras/${s.projectA1Id}/documentos`)
  await expect(page.getByText('ART Execução Publicada DEMONSTRATIVO')).toBeVisible()
  await expect(page.getByText(/conselho de classe \(CREA, CAU ou CFT\)/)).toBeVisible()
  await expect(page.getByText('Documento Interno Secreto DEMONSTRATIVO')).toHaveCount(0)
})

test('acessibilidade WCAG 2.1 AA (@axe-core/playwright): 0 violações serious/critical com marca escura e clara', async ({ context, page }) => {
  const s = await createPortalScenario(page, '#1B4332')
  await signIn(context, s.clientA1)

  const routes: Array<[string, string, string | RegExp]> = [
    ['/portal/obras', 'Lista de obras (marca escura)', /Obra A1 .* DEMONSTRATIVO/],
    [`/portal/obras/${s.projectA1Id}`, 'Resumo da obra (marca escura)', 'Estacas conferidas pelo engenheiro DEMONSTRATIVO'],
    [`/portal/obras/${s.projectA1Id}/etapas`, 'Etapas da obra (marca escura)', 'Estacas ocultas DEMONSTRATIVO'],
    [`/portal/obras/${s.projectA1Id}/fotos`, 'Galeria de fotos (marca escura)', 'Armadura das estacas DEMONSTRATIVO'],
    [`/portal/obras/${s.projectA1Id}/atualizacoes`, 'Linha do tempo (marca escura)', 'Estacas conferidas pelo engenheiro DEMONSTRATIVO'],
    [`/portal/obras/${s.projectA1Id}/documentos`, 'Documentos (marca escura)', 'ART Execução Publicada DEMONSTRATIVO'],
    [`/portal/obras/${s.projectA2Id}`, 'Obra não encontrada (neutro)', 'Obra não encontrada'],
  ]

  for (const [path, label, readyText] of routes) {
    await page.goto(path)
    await expect(page.locator('main h1')).toBeVisible()
    await expect(page.getByText(readyText)).toBeVisible()
    await expectNoSevereAxeViolations(page, label)
  }

  // Troca para marca clara (#F2C94C) para validar algoritmo de contraste AA em tempo real.
  const { error } = await admin().from('organizations').update({ brand_color: '#F2C94C' }).eq('id', s.orgId)
  expect(error).toBeNull()

  await page.goto(`/portal/obras/${s.projectA1Id}`)
  await expect(page.locator('main h1')).toBeVisible()
  await expect(page.getByText('Estacas conferidas pelo engenheiro DEMONSTRATIVO')).toBeVisible()
  await expectNoSevereAxeViolations(page, 'Resumo da obra (marca clara #F2C94C)')

  await page.goto(`/portal/obras/${s.projectA1Id}/etapas`)
  await expect(page.locator('main h1')).toBeVisible()
  await expect(page.getByText('Estacas ocultas DEMONSTRATIVO')).toBeVisible()
  await expectNoSevereAxeViolations(page, 'Etapas da obra (marca clara #F2C94C)')
})

test('navegação por teclado: acordeão, diálogo de serviço oculto e lightbox (Tab, Arrow, Escape)', async ({ context, page }) => {
  const s = await createPortalScenario(page)
  await signIn(context, s.clientA1)

  // Etapas: acordeão e modal de ajuda "O que é isso?" via teclado.
  await page.goto(`/portal/obras/${s.projectA1Id}/etapas`)
  const accordion = page.getByRole('button', { name: /Infraestrutura DEMONSTRATIVO/ })
  await accordion.focus()
  await expect(accordion).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Enter')
  await expect(accordion).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Space')
  await expect(accordion).toHaveAttribute('aria-expanded', 'true')

  const helpBtn = page.getByRole('button', { name: 'O que é isso?' })
  await helpBtn.focus()
  await page.keyboard.press('Enter')
  const helpDialog = page.getByRole('dialog', { name: 'O que é um serviço oculto?' })
  await expect(helpDialog).toBeVisible()
  await expect(page.getByRole('button', { name: 'Fechar explicação' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Entendi' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Fechar explicação' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(helpDialog).toHaveCount(0)
  await expect(helpBtn).toBeFocused()

  // Galeria: abrir foto com Enter, navegar com setas e fechar com Escape devolvendo foco.
  await page.goto(`/portal/obras/${s.projectA1Id}/fotos`)
  const firstTile = page.getByRole('button', { name: /Paredes externas DEMONSTRATIVO/ })
  await firstTile.focus()
  await page.keyboard.press('Enter')

  const lightbox = page.getByRole('dialog')
  await expect(lightbox).toBeVisible()
  await expect(page.getByRole('button', { name: 'Fechar visualização da foto' })).toBeFocused()
  await expect(page.getByText('Foto 1 de 2')).toBeVisible()

  await page.keyboard.press('ArrowRight')
  await expect(page.getByText('Foto 2 de 2')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Armadura das estacas DEMONSTRATIVO' })).toBeVisible()

  await page.keyboard.press('ArrowLeft')
  await expect(page.getByText('Foto 1 de 2')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(lightbox).toHaveCount(0)
  await expect(firstTile).toBeFocused()
})

// Dev (vite): módulos e deps servidos um a um; build: chunk db-*.js ou offline-*.js. Qualquer um deles indica a fila da equipe.
const offlineModule = /\/node_modules\/\.vite\/deps\/dexie|\/src\/features\/offline\/(db|sync|cache|useOutbox|SyncIndicator)\b|\/assets\/(db|offline)-/i
const localDatabases = (page: Page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))

test('cliente do login ao Sair não baixa a fila offline (Dexie) nem cria o banco local', async ({ page }) => {
  const s = await createPortalScenario(page)
  const requested: string[] = []
  page.on('request', (request) => { if (offlineModule.test(request.url())) requested.push(request.url()) })

  // Link do portal sem sessão -> /entrar -> link do e-mail -> retorno do login -> portal.
  await page.goto('/portal/obras')
  await expect(page).toHaveURL(/\/entrar$/)
  const since = Date.now()
  await requestLink(page, s.clientA1.email)
  await page.goto(await magicLink(s.clientA1.email, since))
  await expect(page.getByText(/Obra A1 .* DEMONSTRATIVO/).first()).toBeVisible()

  // Entradas em que ainda não se sabe o papel: "/" e o início da empresa (destino do convite aceito).
  for (const route of ['/', `/org/${s.orgId}`]) {
    await page.goto(route)
    await expect(page).toHaveURL(/\/portal\/obras$/)
    await expect(page.getByText(/Obra A1 .* DEMONSTRATIVO/).first()).toBeVisible()
  }
  expect(requested).toEqual([])
  expect(await localDatabases(page)).not.toContain('obra360-offline')

  // Sair limpa o que é da pessoa sem baixar a fila nem criar o banco, também ao abrir o login de novo.
  await page.getByRole('button', { name: 'Sair', exact: true }).click()
  await expect(page).toHaveURL(/\/entrar$/)
  await expect(page.getByLabel('E-mail')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('E-mail')).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(requested).toEqual([])
  expect(await localDatabases(page)).not.toContain('obra360-offline')
})

test('portal em aparelho limpo não baixa a fila offline da equipe (Dexie) nem cria o banco local', async ({ context, page }) => {
  const s = await createPortalScenario(page)
  await signIn(context, s.clientA1)
  const requested: string[] = []
  page.on('request', (request) => { if (offlineModule.test(request.url())) requested.push(request.url()) })

  for (const route of ['/portal/obras', `/portal/obras/${s.projectA1Id}`]) {
    await page.goto(route)
    await expect(page.getByText(/Obra A1 .* DEMONSTRATIVO/).first()).toBeVisible()
  }
  expect(requested).toEqual([])
  expect(await localDatabases(page)).not.toContain('obra360-offline')
})

test('ciência: só cliente com permissão vê o botão e registra a ciência da atualização', async ({ context, page }) => {
  const s = await createPortalScenario(page)
  await signIn(context, s.clientA1)

  // Sem can_acknowledge (padrão): a atualização aparece, mas sem botão de ciência.
  await page.goto(`/portal/obras/${s.projectA1Id}/atualizacoes`)
  await expect(page.getByText('Estacas conferidas pelo engenheiro DEMONSTRATIVO')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Registrar ciência' })).toHaveCount(0)

  // A construtora libera a ciência para o cliente da obra A1.
  const { error } = await admin().from('project_clients').update({ can_acknowledge: true })
    .eq('organization_id', s.orgId).eq('project_id', s.projectA1Id)
  if (error) throw error

  await page.reload()
  await expect(page.getByText(/assinatura eletrônica simples/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Registrar ciência' }).first().click()
  await expect(page.getByRole('status').filter({ hasText: 'Ciência registrada em' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Registrar ciência' })).toHaveCount(0)

  // Persistida no servidor: depois de recarregar, a ciência continua registrada e o botão não volta.
  await page.reload()
  await expect(page.getByRole('status').filter({ hasText: 'Ciência registrada em' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Registrar ciência' })).toHaveCount(0)
})
