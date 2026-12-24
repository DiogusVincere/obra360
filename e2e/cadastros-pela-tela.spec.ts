// Cadastros pela tela contra o banco real (sem simular a API): ficha da obra, ART sem PDF e vínculo de cliente.
// Os testes de tela simulam a API e os do banco inserem direto; estes pegam o que quebra entre os dois. Dados DEMONSTRATIVOS.
import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { addAdmin, admin, fieldScenario, signIn, type FieldScenario } from './support'

test('obra criada pela tela com a ficha completa reabre com os mesmos dados', async ({ context, page }) => {
  const boss = await addAdmin(await fieldScenario())
  await signIn(context, boss)
  const code = `FICHA-${randomUUID().slice(0, 6)}`
  await page.goto(`/org/${boss.orgId}/obras/nova`)
  await page.getByLabel(/^Nome/).fill('Obra da ficha DEMONSTRATIVO')
  await page.getByLabel(/^Código/).fill(code)
  await page.getByLabel(/^Endereço/).fill('Rua DEMONSTRATIVA, 10')
  await page.getByLabel(/^Bairro/).fill('Centro')
  await page.getByLabel(/^Cidade/).fill('Curitiba')
  await page.getByLabel(/^UF/).selectOption('PR')
  await page.getByRole('button', { name: 'Salvar obra' }).click()
  await expect(page).toHaveURL(new RegExp(`/org/${boss.orgId}/obras/[0-9a-f-]{36}$`))

  await page.reload()
  await expect(page.getByLabel(/^Código/)).toHaveValue(code)
  await expect(page.getByLabel(/^Endereço/)).toHaveValue('Rua DEMONSTRATIVA, 10')
  await expect(page.getByLabel(/^Bairro/)).toHaveValue('Centro')
  await expect(page.getByLabel(/^Cidade/)).toHaveValue('Curitiba')
  await expect(page.getByLabel(/^UF/)).toHaveValue('PR')
  const { data } = await admin().from('projects').select('address').eq('organization_id', boss.orgId).eq('code', code).single()
  expect(data?.address).toEqual({ text: 'Rua DEMONSTRATIVA, 10', neighborhood: 'Centro', city: 'Curitiba', state: 'PR' })
})

test('ART sem PDF cadastrada pela tela aparece na lista', async ({ context, page }) => {
  const boss = await addAdmin(await fieldScenario())
  await signIn(context, boss)
  const number = `${Date.now()}`.slice(-9)
  await page.goto(`/org/${boss.orgId}/obras/${boss.projectId}/responsabilidade-tecnica`)
  await page.getByRole('button', { name: 'Novo registro' }).click()
  const form = page.locator('form')
  await form.getByLabel(/^Número/).fill(number)
  await form.getByLabel(/^Profissional/).fill('Profissional DEMONSTRATIVO')
  await form.getByLabel(/^UF/).selectOption('PR')
  await form.getByLabel('Execução').check()
  await form.getByLabel('Registrada em').fill('2026-12-01')
  await form.getByRole('button', { name: 'Salvar registro' }).click()
  await expect(page.getByText('Registro salvo.').first()).toBeVisible()
  const row = page.getByRole('listitem').filter({ hasText: `ART ${number}` })
  await expect(row).toContainText('Sem comprovante anexado')

  await page.reload()
  await expect(page.getByRole('listitem').filter({ hasText: `ART ${number}` })).toBeVisible()
})

/** Cliente DEMONSTRATIVO com conta na empresa, ainda sem vínculo com a obra. */
async function unlinkedClient(s: FieldScenario) {
  const db = admin()
  const tag = randomUUID().slice(0, 8)
  const email = `cliente-${tag}@teste.local`
  const password = `Teste-${randomUUID()}`
  const name = `Cliente ${tag} DEMONSTRATIVO`
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await db.from('organization_members').insert({ organization_id: s.orgId, profile_id: data.user.id, role: 'client',
    created_by: s.userId }))
  check(await db.from('clients').insert({ organization_id: s.orgId, name, email, person_type: 'PF', profile_id: data.user.id,
    created_by: s.userId }))
  return { user: { ...s, userId: data.user.id, email, password }, name }
}

test('cliente com conta vinculado pela tela entra e vê a obra no portal', async ({ browser, baseURL, context, page }) => {
  const boss = await addAdmin(await fieldScenario())
  const client = await unlinkedClient(boss)
  const { data: project } = await admin().from('projects').select('name').eq('id', boss.projectId).single()
  await signIn(context, boss)
  await page.goto(`/org/${boss.orgId}/obras/${boss.projectId}`)
  await page.getByLabel('Cliente a vincular').selectOption({ label: client.name })
  await page.getByRole('button', { name: 'Vincular cliente' }).click()
  await expect.poll(async () => (await admin().from('project_clients').select('id').eq('project_id', boss.projectId)
    .is('archived_at', null)).data?.length).toBe(1)

  const clientContext = await browser.newContext({ baseURL })
  await signIn(clientContext, client.user)
  const portal = await clientContext.newPage()
  await portal.goto('/portal/obras')
  await expect(portal.getByText(project!.name).first()).toBeVisible()
  await clientContext.close()
})
