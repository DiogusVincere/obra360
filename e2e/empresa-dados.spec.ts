// Tela "Dados da empresa" no navegador, contra o banco local. Cada cenário cria a própria empresa. Dados DEMONSTRATIVO.
import { expect, test } from '@playwright/test'
import { addAdmin, addUser, admin, fieldScenario, signIn } from './support'

const stored = async (orgId: string) => {
  const { data, error } = await admin().from('organizations').select('legal_name, cnpj').eq('id', orgId).single()
  if (error) throw error
  return data
}

test('admin corrige razão social e CNPJ com letras pelo painel; CNPJ com letra no fim não grava', async ({ context, page }) => {
  const boss = await addAdmin(await fieldScenario())
  await signIn(context, boss)
  await page.goto(`/org/${boss.orgId}`)
  await page.getByRole('link', { name: /^Dados da empresa/ }).click()
  await expect(page).toHaveURL(new RegExp(`/org/${boss.orgId}/empresa$`))

  await page.locator('#empresa-razao').fill('Construtora DEMONSTRATIVO Ltda')
  await page.locator('#empresa-cnpj').fill('12.abc.345/01de-35')
  await page.getByRole('button', { name: 'Salvar dados' }).click()
  await expect(page.getByText('Dados da empresa salvos.')).toBeVisible()
  expect(await stored(boss.orgId)).toEqual({ legal_name: 'Construtora DEMONSTRATIVO Ltda', cnpj: '12ABC34501DE35' })

  await page.reload()
  await expect(page.locator('#empresa-razao')).toHaveValue('Construtora DEMONSTRATIVO Ltda')
  await expect(page.locator('#empresa-cnpj')).toHaveValue('12ABC34501DE35')

  // Letra num dígito verificador: o campo avisa e nada é enviado.
  await page.locator('#empresa-cnpj').fill('12ABC34501DE3X')
  await page.getByRole('button', { name: 'Salvar dados' }).click()
  await expect(page.locator('#erro-cnpj')).toContainText('14 posições')
  await expect(page.locator('#empresa-cnpj')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('#empresa-cnpj')).toBeFocused()
  expect((await stored(boss.orgId)).cnpj).toBe('12ABC34501DE35')
})

test('quem não é admin não vê o link e, pelo endereço, vê a recusa sem formulário', async ({ context, page }) => {
  const engineer = await addUser(await fieldScenario(), 'engineer')
  await signIn(context, engineer)
  await page.goto(`/org/${engineer.orgId}`)
  await expect(page.getByRole('link', { name: /^Equipe e clientes/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Dados da empresa/ })).toHaveCount(0)

  await page.goto(`/org/${engineer.orgId}/empresa`)
  await expect(page.getByText('Só o administrador da empresa pode corrigir a razão social e o CNPJ.')).toBeVisible()
  await expect(page.locator('#empresa-cnpj')).toHaveCount(0)
})
