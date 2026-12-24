// Cenário DEMONSTRATIVO do Portal do Cliente (Brief G-02), compartilhado pelo E2E do portal e pelo Lighthouse (PERF-01).
import { createHash, randomUUID } from 'node:crypto'
import { type Page } from '@playwright/test'
import { admin, userClient, type FieldScenario } from './support'
/** Gera um JPEG real (320×240, sem EXIF/GPS) no próprio navegador para testar Storage local e img. */
export async function createDemoJpeg(page: Page, label: string): Promise<Buffer> {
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

export type PortalScenario = {
  orgId: string
  projectA1Id: string
  projectA2Id: string
  clientA1: FieldScenario
  clientA2: FieldScenario
  groupVisibleId: string
  serviceHiddenId: string
  serviceVisibleId: string
  /** Engenheiro da obra A1, para publicar com o portal aberto (E2E de dado velho). */
  engineer: FieldScenario
  /** Retrato de 66,7% tirado e ainda não publicado. */
  pendingSnapshotId: string
  /** Documento publicado na versão 1. */
  documentId: string
}

export async function createPortalScenario(page: Page, brandColor = '#1B4332'): Promise<PortalScenario> {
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
        address: { text: 'Rua das Palmeiras, 100 DEMONSTRATIVO', neighborhood: 'Jardim Europa', city: 'Campinas', state: 'SP' },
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
        address: { text: 'Rua Secreta, 200 DEMONSTRATIVO', neighborhood: 'Cambuí', city: 'Campinas', state: 'SP' },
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
  const snap2 = await engClient.rpc('take_progress_snapshot', { p_project: projectA1Id, p_kind: 'manual' })
  if (snap2.error) throw snap2.error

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
  // O PDF de cada versão vai ao Storage, como no envio real: o download do portal precisa do arquivo.
  for (const id of [attPubId, attIntId]) {
    const up = await db.storage.from('org-files').upload(`org/${orgId}/project/${projectA1Id}/${id}/display`, pdfBytes,
      { contentType: 'application/pdf', upsert: true })
    if (up.error) throw up.error
  }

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
    engineer: engScenario,
    pendingSnapshotId: snap2.data as string,
    documentId: docPubId,
    clientA1: { orgId, projectId: projectA1Id, nodeId: serviceVisibleId, userId: cli1.userId, email: cli1.email, password: cli1.password },
    clientA2: { orgId, projectId: projectA2Id, nodeId: serviceVisibleId, userId: cli2.userId, email: cli2.email, password: cli2.password },
  }
}
