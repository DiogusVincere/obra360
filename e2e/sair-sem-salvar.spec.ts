// Trocar de tela com texto não salvo pergunta antes; cancelar mantém tela, texto e endereço, também no botão Voltar.
import { expect, test } from '@playwright/test'
import { fieldScenario, signIn } from './support'

test('RDO com texto não salvo: link, botão Voltar e Sair perguntam; cancelar mantém a tela', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  const project = `/org/${s.orgId}/obras/${s.projectId}`
  const questions: string[] = []
  let accept = false
  page.on('dialog', (dialog) => { questions.push(dialog.message()); return accept ? dialog.accept() : dialog.dismiss() })

  await page.goto(project)
  await page.locator(`a[href="${project}/rdo"]`).click()
  await page.getByRole('button', { name: 'Adicionar função' }).click()
  const role = page.getByLabel('Função', { exact: true })
  await role.fill('Equipe DEMONSTRATIVA')

  await page.getByRole('link', { name: 'Meu perfil' }).click()
  await expect.poll(() => questions.length).toBe(1)
  expect(questions[0]).toContain('descartar o que não foi salvo')
  await expect(page).toHaveURL(`${project}/rdo`)
  await expect(role).toHaveValue('Equipe DEMONSTRATIVA')

  await page.evaluate(() => history.back())
  await expect.poll(() => questions.length).toBe(2)
  await expect(page).toHaveURL(`${project}/rdo`)
  await expect(role).toHaveValue('Equipe DEMONSTRATIVA')

  // Fechar ou recarregar: quem pergunta é o navegador.
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => questions.length).toBe(3)
  await expect(role).toHaveValue('Equipe DEMONSTRATIVA')

  // Sair também pergunta: nem tudo que está na tela é guardado na saída (linha incompleta fica de fora).
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect.poll(() => questions.length).toBe(4)
  expect(questions[3]).toContain('Sair mesmo assim?')
  await expect(page).toHaveURL(`${project}/rdo`)
  await expect(role).toHaveValue('Equipe DEMONSTRATIVA')

  accept = true
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page).toHaveURL(/\/entrar$/)
  expect(questions).toHaveLength(5)
})
