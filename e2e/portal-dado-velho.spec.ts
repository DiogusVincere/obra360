// Portal do cliente com a página aberta enquanto a equipe publica: o avanço novo aparece ao voltar à aba,
// e o documento trocado de versão não deixa a pessoa presa na versão antiga. Dados DEMONSTRATIVO.
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { createPortalScenario } from './portal-scenario'
import { admin, signIn, userClient } from './support'

/** A equipe publica pela tela da obra, noutro navegador. */
async function publishByScreen(browser: Browser, s: Awaited<ReturnType<typeof createPortalScenario>>, button: string) {
  const team = await browser.newContext()
  await signIn(team, s.engineer)
  const page = await team.newPage()
  await page.goto(`/org/${s.orgId}/obras/${s.projectA1Id}`)
  await page.getByRole('button', { name: button }).click()
  await expect(page.getByRole('button', { name: button })).toHaveCount(0)
  await team.close()
}

// A aba volta a ficar visível (a pessoa troca de app e volta ao navegador).
const backToTab = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

test('avanço publicado com a obra aberta aparece ao voltar à aba; endereço só com bairro e cidade', async ({ context, page }) => {
  const s = await createPortalScenario(page)
  await signIn(context, s.clientA1)

  await page.goto(`/portal/obras/${s.projectA1Id}`)
  const bar = page.getByRole('progressbar', { name: 'Avanço físico publicado da obra' })
  await expect(bar).toHaveAttribute('aria-valuenow', '50')
  await expect(page.getByText('Jardim Europa · Campinas/SP')).toBeVisible()
  await expect(page.getByText(/Rua das Palmeiras/)).toHaveCount(0)

  const eng = await userClient(s.engineer)
  expect((await eng.rpc('publish_progress_snapshot', { p_snapshot: s.pendingSnapshotId })).error).toBeNull()

  await backToTab(page)
  await expect(bar).toHaveAttribute('aria-valuenow', '67')
})

test('documento trocado de v1 para v2 com a lista aberta: baixar a v1 avisa e mostra a v2', async ({ browser, context, page }) => {
  const s = await createPortalScenario(page)
  await signIn(context, s.clientA1)

  await page.goto(`/portal/obras/${s.projectA1Id}/documentos`)
  await expect(page.getByText(/Versão v1/)).toBeVisible()

  // A equipe publica a versão 2 com a lista do cliente aberta.
  const db = admin()
  const attachmentId = randomUUID()
  const versionId = randomUUID()
  const pdf = Buffer.from('%PDF-1.4\n%DEMONSTRATIVO v2\n%%EOF\n', 'utf8')
  const hash = createHash('sha256').update(pdf).digest('hex')
  const base = { organization_id: s.orgId, project_id: s.projectA1Id, created_by: s.engineer.userId }
  const up = await db.storage.from('org-files').upload(`org/${s.orgId}/project/${s.projectA1Id}/${attachmentId}/display`, pdf,
    { contentType: 'application/pdf', upsert: true })
  expect(up.error).toBeNull()
  expect((await db.from('attachments').insert({ ...base, id: attachmentId, kind: 'document', mime: 'application/pdf',
    size_bytes: pdf.byteLength, sha256_original: hash, sha256_stored: hash, upload_status: 'complete',
    uploaded_at: new Date().toISOString(), author_id: s.engineer.userId })).error).toBeNull()
  expect((await db.from('document_versions').insert({ ...base, id: versionId, document_id: s.documentId,
    attachment_id: attachmentId, version: 2 })).error).toBeNull()
  await publishByScreen(browser, s, 'Publicar versão 2')

  await page.getByRole('button', { name: /Baixar PDF/ }).first().click()
  await expect(page.getByText(/mudou desde que a lista foi aberta/)).toBeVisible()
  await expect(page.getByText(/Versão v2/)).toBeVisible()
  await expect(page.getByText(/Versão v1/)).toHaveCount(0)

  // A versão nova baixa de verdade: o aviso acima não pode vir de um download quebrado.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Baixar PDF/ }).first().click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.pdf$/)
  expect(readFileSync(await download.path()).toString()).toContain('DEMONSTRATIVO v2')
})

test('documento publicado sem troca de versão baixa o PDF', async ({ context, page }) => {
  const s = await createPortalScenario(page)
  await signIn(context, s.clientA1)
  await page.goto(`/portal/obras/${s.projectA1Id}/documentos`)
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Baixar PDF/ }).first().click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.pdf$/)
  await expect(page.getByText(/mudou desde que a lista foi aberta/)).toHaveCount(0)
})
