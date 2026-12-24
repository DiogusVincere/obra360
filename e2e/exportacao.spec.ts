// Exportação completa da empresa (C-04) de ponta a ponta, contra a função data-export, o banco e o Storage locais:
// o administrador pede pela tela, baixa as partes e o ZIP traz os dados e o PDF da própria empresa, nada de outra.
// A validade dos links fica com outro teste. Dados DEMONSTRATIVOS.
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { expect, test, type BrowserContext } from '@playwright/test'
import { addAdmin, addUser, admin, fieldScenario, signIn, userClient, type FieldScenario } from './support'
import { readZip } from '../src/features/data-export/zip.fixture'

const NOT_CONFIGURED = /ainda não foi configurada neste ambiente/
// Menor PDF que a função aceita; o comentário diferencia o arquivo de cada empresa.
const pdf = (mark: string) => Buffer.from(`%PDF-1.4\n% ${mark}\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`, 'latin1')

/** Envia um PDF de documento pela tela da obra (função project-pdf). */
async function uploadPdf(context: BrowserContext, s: FieldScenario, title: string, file: Buffer) {
  const page = await context.newPage()
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}`)
  await page.getByLabel('Título').fill(title)
  await page.getByLabel('Arquivo PDF').setInputFiles({ name: 'documento.pdf', mimeType: 'application/pdf', buffer: file })
  await page.getByRole('button', { name: 'Enviar PDF' }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await page.close()
}

/** Sem a origem configurada, só a máquina local pula; no CI (ou com a origem definida) o 503 é falha. */
function skipIfNotConfigured(notConfigured: boolean) {
  if (process.env.CI || process.env.DATA_EXPORT_ALLOWED_ORIGIN) {
    expect(notConfigured, 'exportação sem origem configurada no CI: confira DATA_EXPORT_ALLOWED_ORIGIN').toBe(false)
  }
  test.skip(notConfigured, 'data-export sem origem configurada nesta máquina.')
}

test('admin pede pela tela e o ZIP traz os dados e o PDF da empresa, sem nada de outra empresa', async ({ browser }) => {
  test.setTimeout(180_000)
  const tag = randomUUID().slice(0, 8)
  const boss = await addAdmin(await fieldScenario())
  const other = await addAdmin(await fieldScenario())
  const mine = { title: `Memorial ${tag} DEMONSTRATIVO`, file: pdf(`empresa ${tag}`) }
  const theirs = { title: `Laudo outra ${tag} DEMONSTRATIVO`, file: pdf(`outra ${tag}`) }

  const otherContext = await browser.newContext()
  await signIn(otherContext, other)
  await uploadPdf(otherContext, other, theirs.title, theirs.file)
  await otherContext.close()

  const context = await browser.newContext()
  await signIn(context, boss)
  await uploadPdf(context, boss, mine.title, mine.file)
  const page = await context.newPage()
  await page.goto(`/org/${boss.orgId}/exportar-dados`)
  await page.getByRole('button', { name: 'Solicitar exportação' }).click()
  // exact: a região sr-live também anuncia "Exportação de …: Pronta para baixar".
  const ready = page.getByText('Pronta para baixar', { exact: true })
  const alert = page.getByRole('alert').filter({ hasText: NOT_CONFIGURED })
  await expect(ready.or(alert)).toBeVisible({ timeout: 120_000 })
  skipIfNotConfigured(await alert.isVisible())

  await page.getByRole('button', { name: /^Gerar links da exportação/ }).click()
  const links = page.getByRole('link', { name: /^Baixar parte \d+ de \d+/ })
  await expect(links.first()).toBeVisible()
  const { data: row, error: rowError } = await admin().from('data_exports').select('parts').eq('organization_id', boss.orgId)
    .eq('status', 'ready').single()
  if (rowError) throw rowError
  await expect(links).toHaveCount((row.parts as unknown[]).length)
  const files = new Map<string, Uint8Array>()
  // Parte 1: dados (JSON/CSV e manifest); partes 2+: arquivos guardados. O nome de cada entrada é único no conjunto.
  for (let i = 0; i < await links.count(); i++) {
    const [download] = await Promise.all([page.waitForEvent('download'), links.nth(i).click()])
    expect(download.suggestedFilename()).toMatch(/^parte-\d{2}-.*\.zip$/)
    for (const [name, data] of readZip(readFileSync(await download.path()))) {
      expect(files.has(name), `entrada repetida: ${name}`).toBe(false)
      files.set(name, data)
    }
  }
  await context.close()

  const text = (name: string) => {
    const data = files.get(name)
    expect(data, `${name} no ZIP`).toBeDefined()
    return new TextDecoder().decode(data)
  }
  const json = (name: string) => JSON.parse(text(name)) as Record<string, unknown>[]
  expect(json('organizations.json')).toEqual([expect.objectContaining({ id: boss.orgId })])
  expect(text('organizations.csv')).toContain(boss.orgId)
  expect(json('projects.json').map((p) => p.id)).toEqual([boss.projectId])
  expect(json('documents.json')).toEqual([expect.objectContaining({ title: mine.title, project_id: boss.projectId })])
  expect(text('documents.csv')).toContain(mine.title)
  const manifest = JSON.parse(text('manifest.json')) as { tabelas: { tabela: string; linhas: number }[] }
  expect(manifest.tabelas).toContainEqual(expect.objectContaining({ tabela: 'documents', linhas: 1 }))

  // O PDF enviado volta igual, no caminho da obra.
  const stored = [...files].filter(([name]) => name.startsWith(`arquivos/${boss.projectId}/`) && name.endsWith('.pdf'))
  expect(stored.length, 'PDF da empresa no ZIP').toBeGreaterThan(0)
  expect(stored.some(([, data]) => Buffer.from(data).equals(mine.file))).toBe(true)

  // Nada da outra empresa: nem ids, nem título, nem e-mail, nem o arquivo dela.
  for (const [name, data] of files) {
    expect(Buffer.from(data).equals(theirs.file), `PDF da outra empresa em ${name}`).toBe(false)
    const content = new TextDecoder().decode(data)
    for (const leak of [other.orgId, other.projectId, theirs.title, other.email]) {
      expect(name.includes(leak) || content.includes(leak), `${leak} da outra empresa em ${name}`).toBe(false)
    }
  }
})

test('quem não é administrador não pede nem baixa a exportação', async ({ context, page }) => {
  test.setTimeout(180_000)
  const boss = await addAdmin(await fieldScenario())
  const engineer = await addUser(boss, 'engineer')

  // Tela: sem o botão, com o aviso.
  await signIn(context, engineer)
  await page.goto(`/org/${boss.orgId}/exportar-dados`)
  await expect(page.getByText('Só o administrador da empresa pode exportar os dados.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Solicitar exportação' })).toHaveCount(0)

  // Função: pedir é recusado pelo servidor, não só escondido na tela.
  const status = async (client: Awaited<ReturnType<typeof userClient>>, body: object) => {
    const { error } = await client.functions.invoke('data-export', { body })
    return (error as { context?: Response } | null)?.context?.status ?? 200
  }
  const asEngineer = await userClient(engineer)
  const denied = await status(asEngineer, { action: 'request', orgId: boss.orgId })
  skipIfNotConfigured(denied === 503)
  expect(denied).toBe(403)
  const { count } = await admin().from('data_exports').select('id', { count: 'exact', head: true }).eq('organization_id', boss.orgId)
  expect(count).toBe(0)

  // Uma exportação pronta do administrador: o engenheiro não gera links nem baixa a parte direto do Storage.
  const asBoss = await userClient(boss)
  const { data: requested, error } = await asBoss.functions.invoke<{ exportId: string }>('data-export',
    { body: { action: 'request', orgId: boss.orgId } })
  if (error) throw error
  const exportId = requested!.exportId
  let parts: { path: string }[] = []
  await expect.poll(async () => {
    const { data, error: readError } = await admin().from('data_exports').select('status, parts').eq('id', exportId).single()
    if (readError) throw readError
    parts = (data.parts ?? []) as { path: string }[]
    return data.status
  }, { timeout: 120_000 }).toBe('ready')
  expect(parts.length).toBeGreaterThan(0)
  const path = parts[0]!.path
  // Controle positivo: o caminho existe e tem conteúdo; as recusas abaixo não podem vir de um caminho errado.
  const real = await admin().storage.from('org-exports').download(path)
  if (real.error) throw real.error
  expect(real.data.size).toBeGreaterThan(0)

  // O administrador da própria empresa gera os links: um `links` que sempre desse 404 não passa nas recusas abaixo.
  expect(await status(asBoss, { action: 'links', exportId }), 'admin da empresa: links').toBe(200)

  // Engenheiro da empresa e administrador de outra empresa: sem links e sem a parte direto do Storage.
  const outsider = await userClient(await addAdmin(await fieldScenario()))
  for (const [who, client] of [['engenheiro', asEngineer], ['admin de outra empresa', outsider]] as const) {
    expect(await status(client, { action: 'links', exportId }), `${who}: links`).toBe(404)
    const storage = client.storage.from('org-exports')
    expect((await storage.download(path)).data, `${who} baixou a parte direto do Storage`).toBeNull()
    expect((await storage.createSignedUrl(path, 60)).data, `${who} gerou link da parte`).toBeNull()
  }
})
