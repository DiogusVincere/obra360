// Primeiros passos de uma empresa nova pela tela, contra o banco real (sem simular a API): criar a empresa com o aceite
// dos termos, cadastrar cliente, montar a EAP e publicar um modelo de FVS. Em série: o mesmo usuário e a mesma empresa
// seguem de um teste para o outro (o job e2e já é o mais demorado do CI). Cada resultado é conferido no banco ou ao
// recarregar, nunca só pela mensagem de sucesso. Dados DEMONSTRATIVOS.
import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { admin, signIn, userClient, type FieldScenario } from './support'

test.describe.configure({ mode: 'serial' })

const tag = randomUUID().slice(0, 8)
// Preenchido pelo 1º teste; os seguintes dependem dele (em série, falha no 1º pula o resto).
const s = { email: `dono-${tag}@teste.local`, password: `Teste-${randomUUID()}` } as FieldScenario

/** Dados da consulta; erro ou resposta vazia viram falha na hora, nunca lista vazia. */
function must<T>(r: { data: T; error: unknown }): NonNullable<T> {
  if (r.error) throw r.error
  if (r.data == null) throw new Error('E2E: consulta sem dados')
  return r.data
}

test.beforeAll(async () => {
  const { data, error } = await admin().auth.admin.createUser({ email: s.email, password: s.password, email_confirm: true })
  if (error) throw error
  s.userId = data.user.id
})

test('empresa criada pela tela: o criador é administrador e o aceite dos três termos fica gravado', async ({ context, page }) => {
  await signIn(context, s)
  await page.goto('/criar-empresa')
  await page.getByLabel('Seu nome').fill('Dono DEMONSTRATIVO')
  await page.getByLabel('Nome da empresa').fill(`Construtora ${tag} DEMONSTRATIVO`)
  for (const doc of ['Termos de uso', 'Política de privacidade', 'Acordo de tratamento de dados (DPA)']) {
    await page.getByLabel(`Li e aceito: ${doc}`).check()
  }
  await page.getByRole('button', { name: 'Criar empresa' }).click()
  await expect(page).toHaveURL(/\/org\/[0-9a-f-]{36}\/membros$/)
  s.orgId = page.url().match(/\/org\/([0-9a-f-]{36})\//)![1]!

  const db = admin()
  const member = must(await db.from('organization_members').select('role, can_manage_users')
    .eq('organization_id', s.orgId).eq('profile_id', s.userId).single())
  expect(member).toEqual({ role: 'admin', can_manage_users: true })
  const accepted = await db.from('terms_acceptances').select('id', { count: 'exact', head: true })
    .eq('organization_id', s.orgId).eq('profile_id', s.userId)
  if (accepted.error) throw accepted.error
  expect(accepted.count).toBe(3)
  await page.reload()
  await expect(page).toHaveURL(new RegExp(`/org/${s.orgId}/membros$`))
  await expect(page.getByRole('navigation', { name: 'Caminho' })).toContainText(`Construtora ${tag} DEMONSTRATIVO`)
  await expect(page.getByRole('heading', { name: 'Equipe e clientes' })).toBeVisible()
})

test('cliente PJ cadastrado pela tela reaparece ao recarregar, com o CNPJ só mascarado', async ({ context, page }) => {
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/clientes`)
  const name = `Cliente ${tag} DEMONSTRATIVO`
  await page.getByRole('button', { name: 'Novo cliente' }).click()
  await page.getByLabel('Nome ou razão social').fill(name)
  await page.getByLabel('Tipo de pessoa').selectOption('PJ')
  await page.getByLabel(/^CNPJ/).fill('11.222.333/0001-81')
  await page.getByLabel('E-mail').fill(`cliente-${tag}@teste.local`)
  await page.getByRole('button', { name: 'Salvar cliente' }).click()
  await expect.poll(async () => must(await admin().from('clients').select('id').eq('organization_id', s.orgId)).length)
    .toBe(1)

  await page.reload()
  await expect(page.getByRole('listitem').filter({ hasText: name }).first()).toBeVisible()
  await expect(page.getByText('11.222.333/0001-81')).toHaveCount(0)
  const client = must(await admin().from('clients').select('person_type, document_number_masked')
    .eq('organization_id', s.orgId).single())
  // Máscara de app.mask_client_document: só o miolo do CNPJ fica legível.
  expect(client).toEqual({ person_type: 'PJ', document_number_masked: '**.222.333/****-**' })
  await expect(page.getByRole('listitem').filter({ hasText: name }).first()).toContainText('**.222.333/****-**')
})

test('EAP montada pela tela: etapa com serviço por quantidade fica no lugar certo ao recarregar', async ({ context, page }) => {
  s.projectId = randomUUID()
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await admin().from('projects').insert({ id: s.projectId, organization_id: s.orgId, code: `PP-${tag}`,
    name: `Obra ${tag} DEMONSTRATIVO`, type: 'residential_new', contract_mode: 'lump_sum', status: 'in_progress',
    created_by: s.userId }))
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  const form = page.getByRole('form', { name: 'Incluir item na EAP' })
  await form.getByLabel('Nome').fill('Fundação DEMONSTRATIVA')
  await form.getByLabel('Tipo').selectOption('group')
  await form.getByRole('button', { name: 'Incluir' }).click()
  await expect(form.getByLabel('Dentro de').locator('option', { hasText: 'Fundação DEMONSTRATIVA' })).toHaveCount(1)

  await form.getByLabel('Nome').fill('Sapatas DEMONSTRATIVO')
  await form.getByLabel('Tipo').selectOption('service')
  await form.getByLabel('Dentro de').selectOption({ label: 'Fundação DEMONSTRATIVA' })
  await form.getByLabel('Medição').selectOption('quantity')
  await form.getByLabel('Unidade (opcional)').fill('m³')
  await form.getByLabel('Quantidade planejada').fill('12,5')
  await form.getByRole('button', { name: 'Incluir' }).click()

  const nodes = async () => must(await admin().from('wbs_nodes')
    .select('id, parent_id, kind, name, unit, planned_qty, measurement_method').eq('project_id', s.projectId).eq('active', true))
  await expect.poll(async () => (await nodes()).length).toBe(2)
  const all = await nodes()
  const group = all.find((n) => n.kind === 'group')
  expect(all.find((n) => n.kind === 'service')).toMatchObject({ parent_id: group?.id, name: 'Sapatas DEMONSTRATIVO', unit: 'm³',
    planned_qty: 12.5, measurement_method: 'quantity' })

  await page.reload()
  await expect(page.getByText('Fundação DEMONSTRATIVA').first()).toBeVisible()
  await expect(page.getByText('Sapatas DEMONSTRATIVO').first()).toBeVisible()
})

test('modelo de FVS criado e publicado pela tela fica na versão 1 com os itens digitados', async ({ context, page }) => {
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/modelos-fvs`)
  const name = `Alvenaria ${tag} DEMONSTRATIVO`
  const create = page.getByRole('group', { name: 'Novo modelo' })
  await create.getByLabel('Nome').fill(name)
  await create.getByRole('button', { name: 'Criar modelo' }).click()

  const items = page.getByRole('group', { name: `Itens de ${name}` })
  await items.getByLabel('Item 1', { exact: true }).fill('Prumo conferido')
  await items.getByRole('button', { name: 'Adicionar item' }).click()
  await items.getByLabel('Item 2', { exact: true }).fill('Juntas preenchidas')
  await items.getByRole('button', { name: 'Salvar rascunho' }).click()
  await items.getByRole('button', { name: 'Publicar versão' }).click()
  await expect(page.getByText('Versão 1 publicada.')).toBeVisible()

  const db = admin()
  const template = must(await db.from('inspection_templates').select('id').eq('organization_id', s.orgId)
    .eq('name', name).single())
  const versions = must(await db.from('inspection_template_versions').select('version, published_at')
    .eq('template_id', template.id))
  expect(versions).toHaveLength(1)
  expect(versions[0]).toMatchObject({ version: 1 })
  expect(versions[0]!.published_at).toBeTruthy()

  await page.reload()
  await expect(page.getByRole('listitem').filter({ hasText: name })).toContainText(/versão 1 publicada em .* · 2 itens/)
})

test('obra arquivada pela tela sai da lista ativa e recusa gravação; reativada volta a aceitar', async ({ context, page }) => {
  const db = admin()
  const service = must(await db.from('wbs_nodes').select('id').eq('project_id', s.projectId).eq('kind', 'service').single())
  const projectName = `Obra ${tag} DEMONSTRATIVO`
  const archivedAt = async () => must(await db.from('projects').select('archived_at').eq('id', s.projectId).single()).archived_at
  // A gravação é a mesma RPC da tela de EAP, feita como o próprio administrador.
  const setWeight = async (weight: number) => (await userClient(s)).rpc('set_wbs_weight',
    { p_node: service.id, p_weight: weight, p_reason: 'Ajuste DEMONSTRATIVO' })
  // Conta depois da resposta da lista: antes dela, "nenhuma obra" passaria por engano.
  const loaded = () => page.waitForResponse((r) => r.url().includes('/rest/v1/projects?') && r.request().method() === 'GET')
  const listed = (archived: boolean) => async () => {
    let response = loaded()
    await page.goto(`/org/${s.orgId}`)
    await response
    if (archived) {
      response = loaded()
      await page.getByLabel('Mostrar arquivadas').check()
      await response
    }
    await expect(page.getByText('Carregando obras…')).toHaveCount(0)
    return page.getByRole('link', { name: projectName }).count()
  }

  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}`)
  await page.getByRole('button', { name: 'Arquivar obra' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Arquivar obra' }).click()
  await expect.poll(archivedAt).not.toBeNull()
  await expect.poll(listed(false)).toBe(0)
  await expect.poll(listed(true)).toBe(1)
  const refused = await setWeight(2)
  expect(refused.error?.message).toMatch(/Obra arquivada/)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}`)
  await expect(page.getByLabel(/^Nome/)).toBeDisabled()

  await page.getByRole('button', { name: 'Reativar obra' }).click()
  await expect.poll(archivedAt).toBeNull()
  await expect.poll(listed(false)).toBe(1)
  expect((await setWeight(2)).error).toBeNull()
  const weighted = must(await db.from('wbs_nodes').select('weight').eq('id', service.id).single())
  expect(Number(weighted.weight)).toBe(2)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}`)
  await expect(page.getByLabel(/^Nome/)).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Arquivar obra' })).toBeVisible()
})
