// US-21: histórico interno da obra. Admin vê o que alterou (autor e rótulo "Alterado"); colaborador não acessa.
import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { admin, fieldScenario, signIn, type FieldScenario } from './support'

/** Empresa/obra DEMONSTRATIVO do cenário de campo (usuário = colaborador) mais um administrador com nome. */
async function auditScenario(): Promise<{ collaborator: FieldScenario; adminUser: FieldScenario; adminName: string }> {
  const collaborator = await fieldScenario()
  const db = admin()
  const tag = randomUUID().slice(0, 8)
  const email = `admin-${tag}@teste.local`
  const password = `Teste-${randomUUID()}`
  // Sem dígitos: actorDisplay oculta nomes com 7+ dígitos seguidos (parecem telefone), e o tag hex às vezes só tem dígitos.
  const adminName = 'Administrador Auditoria DEMONSTRATIVO'
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await db.from('organization_members').insert({ organization_id: collaborator.orgId, profile_id: data.user.id,
    role: 'admin', can_validate: true, can_publish: true, can_manage_users: true, created_by: collaborator.userId }))
  check(await db.from('profiles').update({ full_name: adminName }).eq('id', data.user.id))
  return { collaborator, adminUser: { ...collaborator, userId: data.user.id, email, password }, adminName }
}

test('admin altera a obra e vê o registro no histórico interno com autor e rótulo Alterado', async ({ context, page }) => {
  const { adminUser: s, adminName } = await auditScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}`)

  const newName = `Obra renomeada ${randomUUID().slice(0, 8)} DEMONSTRATIVO`
  // O rótulo pode trazer "(obrigatório)" para leitor de tela.
  await page.getByRole('textbox', { name: /^Nome( \(obrigatório\))?$/ }).fill(newName)
  await page.getByRole('button', { name: 'Salvar obra' }).click()
  await expect(page.getByText('Obra salva.')).toBeVisible()

  await page.getByRole('link', { name: 'Histórico interno' }).click()
  await expect(page.getByRole('heading', { name: 'Histórico interno' })).toBeVisible()

  const timeline = page.getByRole('list', { name: 'Linha do tempo interna de auditoria da obra' })
  const item = timeline.getByRole('listitem').filter({ hasText: `Por ${adminName}` }).filter({ hasText: 'Alterado' }).first()
  await expect(item).toBeVisible()
  await expect(item.getByText('Obra', { exact: true })).toBeVisible()
  await expect(item.getByText('Alterado', { exact: true })).toBeVisible()
})

test('admin salva a obra duas vezes e não grava por cima do que mudou no servidor', async ({ context, page }) => {
  const { adminUser: s } = await auditScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}`)
  const name = page.getByRole('textbox', { name: /^Nome( \(obrigatório\))?$/ })
  const saved = async () => (await admin().from('projects').select('name, description').eq('id', s.projectId).single()).data

  // O updated_at que a API devolve casa no filtro da gravação seguinte, inclusive depois de salvar.
  for (const value of ['Primeira DEMONSTRATIVA', 'Segunda DEMONSTRATIVA']) {
    await name.fill(value)
    await page.getByRole('button', { name: 'Salvar obra' }).click()
    await expect.poll(async () => (await saved())?.name).toBe(value)
    await expect(page.getByText('Obra salva.')).toBeVisible()
  }

  const { error } = await admin().from('projects').update({ description: 'Gravado por outra pessoa' }).eq('id', s.projectId)
  expect(error).toBeNull()
  await name.fill('Terceira DEMONSTRATIVA')
  await page.getByRole('button', { name: 'Salvar obra' }).click()
  await expect(page.getByRole('alert')).toContainText('recarregar descarta')
  await expect(name).toHaveValue('Terceira DEMONSTRATIVA')
  expect(await saved()).toEqual({ name: 'Segunda DEMONSTRATIVA', description: 'Gravado por outra pessoa' })
})

test('colaborador não vê o link do histórico e a URL direta mostra mensagem de permissão', async ({ context, page }) => {
  const { collaborator: s } = await auditScenario()
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}`)

  // Espera a tela carregar (link de EAP é exibido à equipe) antes de afirmar a ausência do link.
  await expect(page.getByRole('link', { name: 'EAP e progresso' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Histórico interno' })).toHaveCount(0)

  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/auditoria`)
  await expect(page.getByRole('alert')).toHaveText('Você não tem permissão para consultar o histórico interno desta obra.')
  await expect(page.getByRole('list', { name: 'Linha do tempo interna de auditoria da obra' })).toHaveCount(0)
})
