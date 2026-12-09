// Módulo 7a: FVS reprovada pela tela abre a NC vinculada; a FVS fica com hash e sem duplicar a NC.
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'
import { admin, signIn, type FieldScenario } from './support'

/** Empresa, obra e serviço concluído aguardando inspeção; engenheiro que pode validar; modelo de FVS publicado. */
async function qualityScenario(): Promise<FieldScenario & { templateName: string }> {
  const db = admin()
  const tag = randomUUID().slice(0, 8)
  const email = `rt-${tag}@teste.local`
  const password = `Teste-${randomUUID()}`
  const { data: created, error: userError } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (userError) throw userError
  const userId = created.user.id
  const orgId = randomUUID()
  const projectId = randomUUID()
  const nodeId = randomUUID()
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await db.from('organizations').insert({ id: orgId, name: `Construtora ${tag} (DEMONSTRATIVO)`, created_by: userId }))
  check(await db.from('organization_members').insert({ organization_id: orgId, profile_id: userId, role: 'engineer',
    can_validate: true, created_by: userId }))
  check(await db.from('projects').insert({ id: projectId, organization_id: orgId, code: `E2E-${tag}`, name: `Obra ${tag} DEMONSTRATIVO`,
    type: 'residential_new', contract_mode: 'lump_sum', status: 'in_progress', created_by: userId }))
  check(await db.from('wbs_nodes').insert({ id: nodeId, organization_id: orgId, project_id: projectId, kind: 'service',
    name: 'Alvenaria DEMONSTRATIVO', measurement_method: 'percent', requires_inspection: true, created_by: userId }))
  check(await db.from('wbs_nodes').update({ op_status: 'finished', quality_status: 'awaiting_inspection', percent: 100 })
    .eq('id', nodeId))

  // O modelo é criado pelo próprio engenheiro (as RPCs usam quem está logado).
  const rt = createClient(process.env.E2E_SUPABASE_URL as string, process.env.E2E_ANON_KEY as string,
    { auth: { persistSession: false } })
  check(await rt.auth.signInWithPassword({ email, password }))
  const templateName = `Alvenaria ${tag} (DEMONSTRATIVO)`
  const tpl = await rt.rpc('create_inspection_template', { p_org: orgId, p_name: templateName })
  check(tpl)
  check(await rt.rpc('save_inspection_template_draft', { p_template: tpl.data as string,
    p_items: [{ text: 'Prumo conferido' }, { text: 'Juntas preenchidas' }] }))
  check(await rt.rpc('publish_inspection_template', { p_template: tpl.data as string }))
  return { orgId, projectId, nodeId, userId, email, password, templateName }
}

test('FVS reprovada pela tela abre uma NC vinculada e fica com hash', async ({ context, page }) => {
  const s = await qualityScenario()
  // Aprovar e reprovar pedem confirmação (registro imutável).
  page.on('dialog', (d) => void d.accept())
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/qualidade`)

  await expect(page.getByText('Aguardando inspeção')).toBeVisible()
  await page.getByLabel('Modelo').selectOption({ label: `${s.templateName} (versão 1)` })
  await page.getByRole('button', { name: 'Iniciar FVS' }).click()

  const item1 = page.getByRole('group', { name: /^1\. Prumo conferido/ })
  const item2 = page.getByRole('group', { name: /^2\. Juntas preenchidas/ })
  await item1.getByLabel('Conforme', { exact: true }).check()
  await item2.getByLabel('Não conforme', { exact: true }).check()
  await item2.getByLabel('Descreva o problema').fill('Juntas abertas no trecho 2')
  await page.getByLabel(/^Motivo \(obrigatório/).fill('Juntas fora do padrão')
  await page.getByRole('button', { name: 'Reprovar FVS' }).click()

  await expect(page.getByText('FVS reprovada. A NC foi aberta.')).toBeVisible()
  await expect(page.getByText('Reprovado na FVS')).toBeVisible()
  await expect(page.getByText(/^Hash [0-9a-f]{12}…$/)).toBeVisible()
  // O título aparece na lista de NC e no vínculo com o serviço.
  await expect(page.getByText('Reprovação na FVS: Alvenaria DEMONSTRATIVO').first()).toBeVisible()
  await expect(page.getByText(/Juntas preenchidas: Juntas abertas no trecho 2/)).toBeVisible()

  const db = admin()
  const { data: fvs, error } = await db.from('inspections').select('id, status, content_hash, payload').eq('wbs_node_id', s.nodeId)
  expect(error).toBeNull()
  expect(fvs).toHaveLength(1)
  expect(fvs?.[0]?.status).toBe('rejected')
  expect(fvs?.[0]?.content_hash).toMatch(/^[0-9a-f]{64}$/)
  expect((fvs?.[0]?.payload as { service_name?: string } | null)?.service_name).toBe('Alvenaria DEMONSTRATIVO')
  const { data: ncs } = await db.from('nonconformities').select('origin, inspection_id').eq('wbs_node_id', s.nodeId)
  expect(ncs).toEqual([{ origin: 'fvs', inspection_id: fvs?.[0]?.id }])
})

test('FVS aprovada não guarda justificativa de item que voltou a conforme', async ({ context, page }) => {
  const s = await qualityScenario()
  // Aprovar e reprovar pedem confirmação (registro imutável).
  page.on('dialog', (d) => void d.accept())
  await signIn(context, s)
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/qualidade`)
  await page.getByLabel('Modelo').selectOption({ label: `${s.templateName} (versão 1)` })
  await page.getByRole('button', { name: 'Iniciar FVS' }).click()

  const item1 = page.getByRole('group', { name: /^1\. Prumo conferido/ })
  const item2 = page.getByRole('group', { name: /^2\. Juntas preenchidas/ })
  await item1.getByLabel('Conforme', { exact: true }).check()
  await item2.getByLabel('Não conforme', { exact: true }).check()
  await item2.getByLabel('Descreva o problema').fill('Texto que deve sumir')
  await item2.getByLabel('Conforme', { exact: true }).check()
  await page.getByRole('button', { name: 'Aprovar FVS' }).click()

  await expect(page.getByText('FVS aprovada e registrada.')).toBeVisible()
  await expect(page.getByText('Aprovado na FVS')).toBeVisible()
  const { data } = await admin().from('inspection_answers').select('answer, justification, inspections!inner(wbs_node_id)')
    .eq('inspections.wbs_node_id', s.nodeId)
  expect(data?.map((a) => [a.answer, a.justification])).toEqual([['conforming', null], ['conforming', null]])
})
