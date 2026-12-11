// US-22: equipamentos e anotações livres do RDO (offline, pré-preenchimento da véspera e RDO fechado). Dados DEMONSTRATIVOS.
import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { addUser, fieldScenario, signIn, userClient, type FieldScenario } from './support'

const rdoPath = (s: FieldScenario) => `/org/${s.orgId}/obras/${s.projectId}/rdo`

/** Dia civil de São Paulo (a mesma regra da tela), deslocado em `offset` dias. */
function saoPauloDay(offset = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date())
  const [y, m, d] = ['year', 'month', 'day'].map((t) => Number(parts.find((p) => p.type === t)?.value))
  return new Date(Date.UTC(y as number, (m as number) - 1, (d as number) + offset)).toISOString().slice(0, 10)
}

/** Cria o rascunho de um dia pela função do banco, como o colaborador da obra. */
async function seedDraft(s: FieldScenario, date: string, extra: Record<string, unknown>) {
  const client = await userClient(s)
  const { data: revision, error } = await client.rpc('save_daily_report_draft', {
    p_org: s.orgId, p_project: s.projectId, p_report: randomUUID(), p_date: date, p_revision: 0,
    p_workforce: [{ id: randomUUID(), role_name: 'Equipe DEMONSTRATIVA', own_or_third: 'own', quantity: 2 }], ...extra,
  })
  if (error) throw error
  return revision as number
}

async function openDraft(page: Page, s: FieldScenario) {
  await page.goto(rdoPath(s))
  await page.getByRole('button', { name: 'Adicionar função' }).click()
  await page.getByLabel('Função', { exact: true }).fill('Equipe DEMONSTRATIVA')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText('Rascunho salvo.', { exact: true })).toBeVisible()
  // Espera a releitura obrigatória liberar o formulário antes de cortar a rede (corrida conhecida).
  await expect(page.getByLabel('Pessoas', { exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Salvar rascunho' })).toBeEnabled()
}

test('equipamento e anotação salvos offline sincronizam uma única vez', async ({ context, page }) => {
  const scenario = await fieldScenario()
  await signIn(context, scenario)
  await openDraft(page, scenario)

  await context.setOffline(true)
  await page.getByRole('button', { name: 'Adicionar equipamento' }).click()
  await page.getByLabel('Equipamento', { exact: true }).fill('Betoneira DEMONSTRATIVA')
  await page.getByLabel('Quantidade (unidades)').fill('2')
  await page.getByLabel('Ocorrências').fill('Chuva parou a concretagem (DEMONSTRATIVO)')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText(/Rascunho salvo neste aparelho/)).toBeVisible()
  await expect(page.getByTestId('sync-indicator')).toContainText('1 item salvo no aparelho')

  await context.setOffline(false)
  await page.evaluate("window.dispatchEvent(new Event('online'))")
  await expect(page.getByTestId('sync-indicator')).toContainText('Tudo enviado')

  await page.reload()
  await expect(page.getByLabel('Equipamento', { exact: true })).toHaveCount(1)
  await expect(page.getByLabel('Equipamento', { exact: true })).toHaveValue('Betoneira DEMONSTRATIVA')
  await expect(page.getByLabel('Quantidade (unidades)')).toHaveValue('2')
  await expect(page.getByLabel('Ocorrências')).toHaveValue('Chuva parou a concretagem (DEMONSTRATIVO)')

  const client = await userClient(scenario)
  const { data, error } = await client.from('daily_reports')
    .select('occurrences_note, daily_report_entries(type, role_name, quantity)').eq('project_id', scenario.projectId).single()
  expect(error).toBeNull()
  expect(data?.occurrences_note).toBe('Chuva parou a concretagem (DEMONSTRATIVO)')
  expect(data?.daily_report_entries.filter((e) => e.type === 'equipment'))
    .toEqual([{ type: 'equipment', role_name: 'Betoneira DEMONSTRATIVA', quantity: 2 }])
})

test('RDO de hoje sugere os equipamentos copiados do RDO da véspera', async ({ context, page }) => {
  const scenario = await fieldScenario()
  const yesterday = saoPauloDay(-1)
  await seedDraft(scenario, yesterday, {
    p_equipment: [{ id: randomUUID(), role_name: 'Retroescavadeira DEMONSTRATIVA', own_or_third: 'third', quantity: 1 }],
  })
  await signIn(context, scenario)
  await page.goto(rdoPath(scenario))

  const [year, month, day] = yesterday.split('-')
  await expect(page.getByText(`Equipamentos copiados do RDO de ${day}/${month}/${year}.`)).toBeVisible()
  await expect(page.getByLabel('Equipamento', { exact: true })).toHaveValue('Retroescavadeira DEMONSTRATIVA')
  await expect(page.getByRole('group', { name: 'Equipamentos' }).getByLabel('Origem')).toHaveValue('third')
  await expect(page.getByLabel('Quantidade (unidades)')).toHaveValue('1')
  await expect(page.getByRole('button', { name: 'Remover equipamento' })).toBeVisible()
})

test('RDO fechado mostra equipamentos e anotações', async ({ context, page }) => {
  const scenario = await fieldScenario()
  await seedDraft(scenario, saoPauloDay(), {
    // Fechar exige clima e condição de trabalho nos dois turnos.
    p_morning: 'sun', p_afternoon: 'cloud', p_workable_morning: true, p_workable_afternoon: true,
    p_equipment: [{ id: randomUUID(), role_name: 'Gerador DEMONSTRATIVO', own_or_third: 'own', quantity: 3 }],
    p_materials_note: 'Cimento recebido (DEMONSTRATIVO)', p_pending_note: 'Aguardando projeto elétrico (DEMONSTRATIVO)',
  })
  const engineer = await userClient(await addUser(scenario, 'engineer'))
  const { data: rdo, error: readError } = await engineer.from('daily_reports').select('id, revision')
    .eq('project_id', scenario.projectId).single()
  if (readError) throw readError
  const { error: closeError } = await engineer.rpc('close_daily_report', { p_report: rdo.id, p_revision: rdo.revision })
  if (closeError) throw closeError
  const { data: closed, error: statusError } = await engineer.from('daily_reports').select('status').eq('id', rdo.id).single()
  expect(statusError).toBeNull()
  expect(closed?.status).toBe('closed')

  await signIn(context, scenario)
  await page.goto(rdoPath(scenario))
  await expect(page.getByRole('heading', { name: 'RDO fechado' })).toBeVisible()
  await expect(page.getByLabel('Equipamento', { exact: true })).toHaveValue('Gerador DEMONSTRATIVO')
  await expect(page.getByLabel('Quantidade (unidades)')).toHaveValue('3')
  await expect(page.getByLabel('Materiais recebidos')).toHaveValue('Cimento recebido (DEMONSTRATIVO)')
  await expect(page.getByLabel('Pendências')).toHaveValue('Aguardando projeto elétrico (DEMONSTRATIVO)')
  await expect(page.getByRole('button', { name: 'Salvar rascunho' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Remover equipamento' })).toBeHidden()
})
