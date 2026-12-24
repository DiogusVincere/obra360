// PDF do RDO e do relatório de ponta a ponta, com o renderizador falso (e2e/pdf-fake.mjs) no lugar da Cloudflare:
// funções rdo-pdf e report-pdf, Storage, banco, link assinado e download na tela são reais; só a renderização é falsa.
// O renderizador confere o pedido (sem JavaScript, sem recurso externo, com o nome da obra) e simula erro e resposta
// que não é PDF. A renderização real fica para o roteiro manual (docs/implantacao/roteiro.md). Dados DEMONSTRATIVOS.
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { addAdmin, admin, fieldScenario, signIn, userClient, type FieldScenario } from './support'
import { createDemoJpeg } from './portal-scenario'

const FAKE = `http://127.0.0.1:${process.env.E2E_PDF_FAKE_PORT ?? 5189}`
const NOT_CONFIGURED = /ainda não foi configurada neste ambiente/
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

async function fake(path: string, body?: object) {
  const response = await fetch(`${FAKE}${path}`, body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)
  expect(response.ok, `renderizador falso: ${path}`).toBe(true)
  return response.json() as Promise<{ pedidos: number; problemas: string[]; imagens: number }>
}

/** Pedidos que chegaram ao renderizador falso com o nome da obra, e o que ele achou de errado neles. */
const checked = (marker: string) => fake(`/__conferir?contem=${encodeURIComponent(marker)}`)

function saoPauloToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

/** Foto DEMONSTRATIVA concluída no Storage e no banco, tirada agora (cai no período de hoje). Devolve a descrição única. */
async function seedPhoto(s: FieldScenario, jpeg: Buffer, visibleToClient: boolean) {
  const db = admin()
  const id = randomUUID()
  // Mesmo formato de portal-scenario.ts: o banco exige thumb_key, tamanho da miniatura e dimensões (attachments_kind_variant_check).
  const base = `org/${s.orgId}/project/${s.projectId}/${id}`
  for (const variant of ['display', 'thumb']) {
    const up = await db.storage.from('org-files').upload(`${base}/${variant}`, jpeg, { contentType: 'image/jpeg', upsert: false })
    if (up.error) throw up.error
  }
  const at = new Date(Date.now() - 60_000).toISOString()
  const description = `Foto ${visibleToClient ? 'visivel' : 'interna'} DEMONSTRATIVA ${id}`
  const { error } = await db.from('attachments').insert({ id, organization_id: s.orgId, project_id: s.projectId, kind: 'photo',
    mime: 'image/jpeg', size_bytes: jpeg.byteLength, sha256_original: sha256(jpeg), sha256_stored: sha256(jpeg),
    upload_status: 'complete', uploaded_at: at, captured_at: at, author_id: s.userId, created_by: s.userId,
    thumb_key: `${base}/thumb`, thumb_size_bytes: jpeg.byteLength, width: 320, height: 240,
    description, visible_to_client: visibleToClient })
  if (error) throw error
  return description
}

async function projectName(s: FieldScenario) {
  const { data, error } = await admin().from('projects').select('name').eq('id', s.projectId).single()
  if (error) throw error
  return data.name
}

/** Sem o renderizador configurado só a máquina local pula; no CI o 503 é falha. */
async function skipIfNotConfigured(page: Page) {
  const notConfigured = await page.getByRole('alert').filter({ hasText: NOT_CONFIGURED }).isVisible()
  if (process.env.CI) expect(notConfigured, 'rdo-pdf/report-pdf sem o renderizador falso no CI').toBe(false)
  test.skip(notConfigured, 'renderizador de PDF não configurado nesta máquina.')
}

test('PDF do RDO: erro e resposta que não é PDF aparecem na tela, e gerar de novo grava, assina e baixa', async ({ context, page }) => {
  test.setTimeout(180_000)
  const boss = await addAdmin(await fieldScenario())
  const name = await projectName(boss)
  const date = saoPauloToday()
  const { error } = await (await userClient(boss)).rpc('save_daily_report_draft', {
    p_org: boss.orgId, p_project: boss.projectId, p_report: randomUUID(), p_date: date, p_revision: 0,
    p_workforce: [{ id: randomUUID(), role_name: 'Equipe DEMONSTRATIVA', own_or_third: 'own', quantity: 2 }],
    p_morning: 'sun', p_afternoon: 'cloud', p_workable_morning: true, p_workable_afternoon: true,
  })
  if (error) throw error
  await fake('/__observar', { contem: name })
  await fake('/__proximo', { contem: name, resposta: 'erro' })

  await signIn(context, boss)
  page.on('dialog', (d) => void d.accept())
  await page.goto(`/org/${boss.orgId}/obras/${boss.projectId}/rdo?date=${date}`)
  await page.getByRole('button', { name: 'Fechar RDO' }).click()
  await expect(page.getByRole('heading', { name: 'RDO fechado' })).toBeVisible({ timeout: 30_000 })
  const generate = page.getByRole('button', { name: 'Gerar PDF' })
  const failure = page.getByRole('alert').filter({ hasText: 'Não foi possível gerar o PDF. Tente novamente.' })

  // 1º pedido: o renderizador responde 500.
  await generate.click()
  await expect(failure.or(page.getByRole('alert').filter({ hasText: NOT_CONFIGURED }))).toBeVisible({ timeout: 90_000 })
  await skipIfNotConfigured(page)
  expect((await checked(name)).pedidos, 'o edge runtime não alcançou o renderizador falso (host.docker.internal)').toBe(1)

  // 2º pedido: o renderizador responde 200 com algo que não é PDF; a função recusa e nada fica gravado.
  await fake('/__proximo', { contem: name, resposta: 'nao-pdf' })
  await generate.click()
  await expect.poll(async () => (await checked(name)).pedidos, { timeout: 90_000 }).toBe(2)
  await expect(failure).toBeVisible({ timeout: 30_000 })
  const rdoFolder = `org/${boss.orgId}/project/${boss.projectId}/rdo`
  const { data: before } = await admin().storage.from('org-files').list(rdoFolder)
  expect(before ?? [], 'PDF inválido não pode ficar no Storage').toHaveLength(0)

  // 3º pedido: PDF; a tela mostra o código e baixa pelo link assinado os mesmos bytes que foram gravados.
  await generate.click()
  await expect(page.getByText(/^PDF pronto\./)).toBeVisible({ timeout: 90_000 })
  // A mesma pasta agora tem o PDF: o "nada gravado" acima não vinha de um caminho errado.
  const { data: after } = await admin().storage.from('org-files').list(rdoFolder)
  expect(after ?? [], 'uma exportação gravada').toHaveLength(1)
  const { data: stored } = await admin().storage.from('org-files').list(`${rdoFolder}/${after![0]!.name}`)
  expect((stored ?? []).map((f) => f.name)).toEqual(['display'])
  await expect(failure).toBeHidden()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Baixar PDF' }).click()])
  const bytes = readFileSync(await download.path())
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  await expect(page.getByText(sha256(bytes))).toBeVisible()
  const result = await checked(name)
  expect(result).toEqual({ pedidos: 3, problemas: [], imagens: 0 })
})

test('PDF do relatório: erro na tela, gerar de novo, abrir e abrir pelo link compartilhado sem login', async ({ browser }) => {
  test.setTimeout(180_000)
  const boss = await addAdmin(await fieldScenario())
  const name = await projectName(boss)
  const today = saoPauloToday()
  await fake('/__observar', { contem: name })
  await fake('/__proximo', { contem: name, resposta: 'erro' })

  const context = await browser.newContext()
  await signIn(context, boss)
  const page = await context.newPage()
  // Uma foto visível ao cliente e uma interna, no período: o PDF embute só a visível, buscada no Storage pela função.
  // Os bytes são iguais; a legenda (descrição única, impressa no modelo) diz qual entrou.
  const jpeg = await createDemoJpeg(page, 'DEMONSTRATIVO')
  const shown = await seedPhoto(boss, jpeg, true)
  const hidden = await seedPhoto(boss, jpeg, false)
  await fake('/__observar', { contem: shown })
  await fake('/__observar', { contem: hidden })
  await page.goto(`/org/${boss.orgId}/obras/${boss.projectId}/relatorios`)
  await page.getByLabel('Início').fill(today)
  await page.getByLabel('Fim').fill(today)
  await page.getByLabel('Publicar no portal e permitir compartilhamento').check()
  const generate = page.getByRole('button', { name: 'Gerar PDF' })
  const failure = page.getByRole('alert').filter({ hasText: 'Não foi possível gerar o relatório. Tente novamente.' })

  await generate.click()
  await expect(failure.or(page.getByRole('alert').filter({ hasText: NOT_CONFIGURED }))).toBeVisible({ timeout: 90_000 })
  await skipIfNotConfigured(page)
  expect((await checked(name)).pedidos, 'o edge runtime não alcançou o renderizador falso (host.docker.internal)').toBe(1)

  await generate.click()
  const openLink = page.getByRole('link', { name: /^Abrir PDF: / })
  await expect(openLink).toBeVisible({ timeout: 90_000 })
  const internal = await fetch(await openLink.getAttribute('href') as string)
  expect(internal.status).toBe(200)
  const pdf = Buffer.from(await internal.arrayBuffer())
  expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  const { data: reports, error } = await admin().from('report_snapshots').select('pdf_sha256').eq('project_id', boss.projectId)
  if (error) throw error
  expect(reports).toEqual([{ pdf_sha256: sha256(pdf) }])
  expect(await checked(name), 'uma imagem embutida (data:), só a foto visível').toEqual({ pedidos: 2, problemas: [], imagens: 1 })
  expect((await checked(shown)).pedidos, 'a legenda da foto visível está no PDF').toBeGreaterThanOrEqual(1)
  expect((await checked(hidden)).pedidos, 'a foto interna não entra no PDF').toBe(0)

  await page.getByRole('button', { name: /^Criar link: / }).click()
  const shared = await page.getByLabel('Link do relatório').inputValue()
  expect(shared).toMatch(/\/relatorio#[a-f0-9]{64}$/)
  await context.close()

  // Quem recebe o link não tem login: a função resolve o token e assina o mesmo PDF, sem gerar de novo.
  const anonymous = await browser.newContext()
  const visitor = await anonymous.newPage()
  await visitor.goto(shared)
  await visitor.getByRole('button', { name: 'Acessar relatório' }).click()
  const sharedLink = visitor.getByRole('link', { name: 'Abrir PDF (abre em nova aba)' })
  await expect(sharedLink).toBeVisible({ timeout: 30_000 })
  // O link é blob: criado na página do visitante (SharedReportView): só a própria página lê os bytes.
  const href = await sharedLink.getAttribute('href') as string
  expect(href).toMatch(/^blob:/)
  const outside = await visitor.evaluate(async (url) => Array.from(new Uint8Array(await (await fetch(url)).arrayBuffer())), href)
  expect(Buffer.from(outside).equals(pdf)).toBe(true)
  expect((await checked(name)).pedidos, 'o link compartilhado não pode renderizar de novo').toBe(2)
  await anonymous.close()
})
