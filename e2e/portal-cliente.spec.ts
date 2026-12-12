// Brief G-02 (Fase B) — E2E do Portal do Cliente (US-18, US-19, US-20, WCAG 2.1 AA).
// Cobre: isolamento Cliente A1 × Obra A2 por URL direta (resposta neutra "Obra não encontrada"),
// ocultação de itens não publicados (snapshot, EAP, fotos, linha do tempo, documentos),
// @axe-core/playwright com 0 violações serious/critical (marca escura e marca clara) e navegação por teclado.
import { createHash, randomUUID } from 'node:crypto'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { admin, signIn, userClient, type FieldScenario } from './support'

/** Gera um JPEG real (320×240, sem EXIF/GPS) no próprio navegador para testar Storage local e img. */
async function createDemoJpeg(page: Page, label: string): Promise<Buffer> {
  const base64 = await page.evaluate((text) => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 240
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
    ctx.fillStyle = '#1b4332'
    ctx.fillRect(0, 0, 320, 240)
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 20px sans-serif'
    ctx.fillText(text, 20, 120)
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1] as string
  }, label)
  return Buffer.from(base64, 'base64')
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

type PortalScenario = {
  orgId: string
  projectA1Id: string
  projectA2Id: string
  clientA1: FieldScenario
  clientA2: FieldScenario
  groupVisibleId: string
  serviceHiddenId: string
  serviceVisibleId: string
}

async function createPortalScenario(page: Page, brandColor = '#1B4332'): Promise<PortalScenario> {
  const db = admin()
  const tag = randomUUID().slice(0, 8)
  const check = (r: { error: unknown }) => {
    if (r.error) throw r.error
  }

  async function makeUser(prefix: string) {
    const email = `${prefix}-${tag}@teste.local`
    const password = `Teste-${randomUUID()}`
    const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
    if (error) throw error
    return { userId: data.user.id, email, password }
  }

  const eng = await makeUser('eng-portal')
  const cli1 = await makeUser('cli1-portal')
  const cli2 = await makeUser('cli2-portal')

  const orgId = randomUUID()
  const projectA1Id = randomUUID()
  const projectA2Id = randomUUID()
  const clientRow1 = randomUUID()
  const clientRow2 = randomUUID()
  const groupVisibleId = randomUUID()
  const groupHiddenId = randomUUID()
  const serviceHiddenId = randomUUID()
  const serviceVisibleId = randomUUID()
  const serviceInternalId = randomUUID()

  check(
    await db.from('organizations').insert({
      id: orgId,
      name: `Construtora Portal ${tag} (DEMONSTRATIVO)`,
      brand_color: brandColor,
      created_by: eng.userId,
    }),
  )
  check(
    await db.from('profiles').update({ full_name: 'Eng. Responsável DEMONSTRATIVO' }).eq('id', eng.userId),
  )
  check(
    await db.from('organization_members').insert([
      { organization_id: orgId, profile_id: eng.userId, role: 'admin', can_validate: true, can_publish: true, can_manage_users: true, created_by: eng.userId },
      { organization_id: orgId, profile_id: cli1.userId, role: 'client', can_validate: false, can_publish: false, can_manage_users: false, created_by: eng.userId },
      { organization_id: orgId, profile_id: cli2.userId, role: 'client', can_validate: false, can_publish: false, can_manage_users: false, created_by: eng.userId },
    ]),
  )

  check(
    await db.from('projects').insert([
      {
        id: projectA1Id,
        organization_id: orgId,
        code: `G02-A1-${tag}`,
        name: `Obra A1 ${tag} DEMONSTRATIVO`,
        description: 'Residência unifamiliar para acompanhamento no portal (DEMONSTRATIVO).',
        type: 'residential_new',
        contract_mode: 'lump_sum',
        status: 'in_progress',
        address: { text: 'Jardim Europa · Campinas/SP' },
        planned_start: '2026-08-10',
        planned_end: '2027-07-20',
        created_by: eng.userId,
      },
      {
        id: projectA2Id,
        organization_id: orgId,
        code: `G02-A2-${tag}`,
        name: `Obra A2 Secreta ${tag} DEMONSTRATIVO`,
        description: 'Obra de outro cliente que não pode vazar (DEMONSTRATIVO).',
        type: 'renovation',
        contract_mode: 'administration',
        status: 'in_progress',
        address: { text: 'Cambuí · Campinas/SP' },
        planned_start: null,
        planned_end: null,
        created_by: eng.userId,
      },
    ]),
  )

  check(
    await db.from('clients').insert([
      { id: clientRow1, organization_id: orgId, name: 'Ana Cliente DEMONSTRATIVO', email: cli1.email, person_type: 'PF', profile_id: cli1.userId, created_by: eng.userId },
      { id: clientRow2, organization_id: orgId, name: 'Bruno Cliente DEMONSTRATIVO', email: cli2.email, person_type: 'PF', profile_id: cli2.userId, created_by: eng.userId },
    ]),
  )
  check(
    await db.from('project_clients').insert([
      { organization_id: orgId, project_id: projectA1Id, client_id: clientRow1, created_by: eng.userId },
      { organization_id: orgId, project_id: projectA2Id, client_id: clientRow2, created_by: eng.userId },
    ]),
  )

  check(
    await db.from('technical_responsibilities').insert({
      organization_id: orgId,
      project_id: projectA1Id,
      type: 'ART',
      number: `0000-${tag}`,
      professional_name: 'Eng. Responsável DEMONSTRATIVO',
      council: 'CREA',
      uf: 'SP',
      activities: ['execution'],
      registered_on: '2026-08-05',
      status: 'active',
      created_by: eng.userId,
    }),
  )

  // EAP da Obra A1: grupo visível (2 serviços visíveis + 1 interno) e grupo interno oculto.
  check(
    await db.from('wbs_nodes').insert([
      {
        id: groupVisibleId,
        organization_id: orgId,
        project_id: projectA1Id,
        parent_id: null,
        kind: 'group',
        position: 1,
        name: 'Infraestrutura DEMONSTRATIVO',
        weight: 1,
        visible_to_client: true,
        created_by: eng.userId,
      },
      {
        id: groupHiddenId,
        organization_id: orgId,
        project_id: projectA1Id,
        parent_id: null,
        kind: 'group',
        position: 2,
        name: 'Grupo Interno Oculto DEMONSTRATIVO',
        weight: 1,
        visible_to_client: false,
        created_by: eng.userId,
      },
    ]),
  )
  check(
    await db.from('wbs_nodes').insert([
      {
        id: serviceHiddenId,
        organization_id: orgId,
        project_id: projectA1Id,
        parent_id: groupVisibleId,
        kind: 'service',
        position: 1,
        name: 'Estacas ocultas DEMONSTRATIVO',
        weight: 1,
        measurement_method: 'percent',
        requires_inspection: false,
        is_hidden_work: true,
        visible_to_client: true,
        created_by: eng.userId,
      },
      {
        id: serviceVisibleId,
        organization_id: orgId,
        project_id: projectA1Id,
        parent_id: groupVisibleId,
        kind: 'service',
        position: 2,
        name: 'Alvenaria visível DEMONSTRATIVO',
        weight: 1,
        measurement_method: 'percent',
        requires_inspection: false,
        is_hidden_work: false,
        visible_to_client: true,
        created_by: eng.userId,
      },
      {
        id: serviceInternalId,
        organization_id: orgId,
        project_id: projectA1Id,
        parent_id: groupVisibleId,
        kind: 'service',
        position: 3,
        name: 'Serviço Interno Secreto DEMONSTRATIVO',
        weight: 1,
        measurement_method: 'percent',
        requires_inspection: false,
        is_hidden_work: false,
        visible_to_client: false,
        created_by: eng.userId,
      },
    ]),
  )

  // Publica snapshot com 50% ((100 + 50 + 0) / 3) e depois avança ao vivo para 66,7% sem publicar.
  const engScenario: FieldScenario = {
    orgId,
    projectId: projectA1Id,
    nodeId: serviceVisibleId,
    userId: eng.userId,
    email: eng.email,
    password: eng.password,
  }
  const engClient = await userClient(engScenario)
  check(await engClient.rpc('update_service_progress', { p_node: serviceHiddenId, p_percent: 100 }))
  check(await engClient.rpc('change_service_status', { p_node: serviceHiddenId, p_to: 'finished' }))
  check(await engClient.rpc('update_service_progress', { p_node: serviceVisibleId, p_percent: 50 }))
  const snap1 = await engClient.rpc('take_progress_snapshot', { p_project: projectA1Id, p_kind: 'manual' })
  if (snap1.error) throw snap1.error
  check(await engClient.rpc('publish_progress_snapshot', { p_snapshot: snap1.data }))

  // Avanço posterior NÃO publicado: não pode aparecer no portal.
  check(await engClient.rpc('update_service_progress', { p_node: serviceVisibleId, p_percent: 100 }))
  check(await engClient.rpc('take_progress_snapshot', { p_project: projectA1Id, p_kind: 'manual' }))

  // Fotos em Storage local: 1 oculta publicada, 1 comum publicada, 1 interna (não publicada).
  const demoJpeg = await createDemoJpeg(page, 'DEMONSTRATIVO')
  const photoHash = sha256(demoJpeg)
  async function seedPhoto(opts: {
    nodeId: string
    description: string
    locationText: string
    isHiddenWork: boolean
    visibleToClient: boolean
    capturedAt: string
  }) {
    const id = randomUUID()
    const base = `org/${orgId}/project/${projectA1Id}/${id}`
    const uploads = [`${base}/display`, `${base}/thumb`, ...(opts.isHiddenWork ? [`${base}/original`] : [])]
    for (const path of uploads) {
      const up = await db.storage.from('org-files').upload(path, demoJpeg, { contentType: 'image/jpeg', upsert: true })
      if (up.error) throw up.error
    }
    check(
      await db.from('attachments').insert({
        id,
        organization_id: orgId,
        project_id: projectA1Id,
        kind: 'photo',
        mime: 'image/jpeg',
        size_bytes: demoJpeg.byteLength,
        sha256_original: photoHash,
        sha256_stored: photoHash,
        upload_status: 'complete',
        uploaded_at: opts.capturedAt,
        author_id: eng.userId,
        created_by: eng.userId,
        thumb_key: `${base}/thumb`,
        original_key: opts.isHiddenWork ? `${base}/original` : null,
        width: 320,
        height: 240,
        captured_at: opts.capturedAt,
        description: opts.description,
        location_text: opts.locationText,
        is_hidden_work: opts.isHiddenWork,
        visible_to_client: opts.visibleToClient,
        thumb_size_bytes: demoJpeg.byteLength,
        original_size_bytes: opts.isHiddenWork ? demoJpeg.byteLength : null,
      }),
    )
    check(
      await db.from('attachment_links').insert({
        organization_id: orgId,
        project_id: projectA1Id,
        attachment_id: id,
        target_type: 'wbs_node',
        target_id: opts.nodeId,
        created_by: eng.userId,
      }),
    )
  }

  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

  await seedPhoto({
    nodeId: serviceHiddenId,
    description: 'Armadura das estacas DEMONSTRATIVO',
    locationText: 'Fundação · Eixo A',
    isHiddenWork: true,
    visibleToClient: true,
    capturedAt: hoursAgo(3),
  })
  await seedPhoto({
    nodeId: serviceVisibleId,
    description: 'Paredes externas DEMONSTRATIVO',
    locationText: 'Térreo · Fachada leste',
    isHiddenWork: false,
    visibleToClient: true,
    capturedAt: hoursAgo(1),
  })
  await seedPhoto({
    nodeId: serviceVisibleId,
    description: 'Foto Interna Secreta DEMONSTRATIVO',
    locationText: 'Interno',
    isHiddenWork: false,
    visibleToClient: false,
    capturedAt: hoursAgo(0.5),
  })

  // Linha do tempo: 1 publicada (no passado em relação a now()) e 1 rascunho.
  check(
    await db.from('project_updates').insert([
      {
        organization_id: orgId,
        project_id: projectA1Id,
        type: 'validation',
        title: 'Estacas conferidas pelo engenheiro DEMONSTRATIVO',
        body: 'Etapa de estacas conferida e fotos organizadas na galeria de serviços ocultos.',
        published_at: hoursAgo(0.5),
        author_id: eng.userId,
        wbs_node_id: serviceHiddenId,
        created_by: eng.userId,
      },
      {
        organization_id: orgId,
        project_id: projectA1Id,
        type: 'progress',
        title: 'Rascunho Interno Secreto DEMONSTRATIVO',
        body: 'Este rascunho não publicado nunca pode aparecer ao cliente.',
        published_at: null,
        author_id: eng.userId,
        wbs_node_id: null,
        created_by: eng.userId,
      },
    ]),
  )

  // Documentos: 1 publicado e 1 interno.
  const docPubId = randomUUID()
  const docIntId = randomUUID()
  const attPubId = randomUUID()
  const attIntId = randomUUID()
  const verPubId = randomUUID()
  const verIntId = randomUUID()
  const pdfBytes = Buffer.from('%PDF-1.4\n%DEMONSTRATIVO\n%%EOF\n', 'utf8')
  const pdfHash = sha256(pdfBytes)
  const docUploadedAt = hoursAgo(2)

  check(
    await db.from('documents').insert([
      { id: docPubId, organization_id: orgId, project_id: projectA1Id, title: 'ART Execução Publicada DEMONSTRATIVO', category: 'technical_responsibility', created_by: eng.userId },
      { id: docIntId, organization_id: orgId, project_id: projectA1Id, title: 'Documento Interno Secreto DEMONSTRATIVO', category: 'legal', created_by: eng.userId },
    ]),
  )
  check(
    await db.from('attachments').insert([
      { id: attPubId, organization_id: orgId, project_id: projectA1Id, kind: 'document', mime: 'application/pdf', size_bytes: pdfBytes.byteLength, sha256_original: pdfHash, sha256_stored: pdfHash, upload_status: 'complete', uploaded_at: docUploadedAt, author_id: eng.userId, created_by: eng.userId },
      { id: attIntId, organization_id: orgId, project_id: projectA1Id, kind: 'document', mime: 'application/pdf', size_bytes: pdfBytes.byteLength, sha256_original: pdfHash, sha256_stored: pdfHash, upload_status: 'complete', uploaded_at: docUploadedAt, author_id: eng.userId, created_by: eng.userId },
    ]),
  )
  check(
    await db.from('document_versions').insert([
      { id: verPubId, organization_id: orgId, project_id: projectA1Id, document_id: docPubId, attachment_id: attPubId, version: 1, created_by: eng.userId },
      { id: verIntId, organization_id: orgId, project_id: projectA1Id, document_id: docIntId, attachment_id: attIntId, version: 1, created_by: eng.userId },
    ]),
  )
  check(await engClient.rpc('set_project_document_publication', { p_document: docPubId, p_version: verPubId }))

  return {
    orgId,
    projectA1Id,
    projectA2Id,
    groupVisibleId,
    serviceHiddenId,
    serviceVisibleId,
    clientA1: { orgId, projectId: projectA1Id, nodeId: serviceVisibleId, userId: cli1.userId, email: cli1.email, password: cli1.password },
    clientA2: { orgId, projectId: projectA2Id, nodeId: serviceVisibleId, userId: cli2.userId, email: cli2.email, password: cli2.password },
  }
}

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
