// DEPLOY-01 (ADR-0007), fluxos que falam com o Storage/Edge Functions: PDF do RDO (#12), exportação completa da
// empresa (#22), histórico de auditoria da obra (#28) e NC com reinspeção (#42). O build de produção é servido com
// dist/_headers; cada fluxo precisa concluir de verdade e sem nenhuma violação de CSP. Dados DEMONSTRATIVOS.
import { randomUUID } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { expect, test, type Download } from '@playwright/test'
import { addUser, admin, fieldScenario, signIn, userClient, type FieldScenario } from '../support'
import { violations, watchCsp } from './csp-support'

const NOT_CONFIGURED = /ainda não foi configurada neste ambiente/

/** Administrador DEMONSTRATIVO na empresa/obra do cenário de campo. */
async function addAdmin(s: FieldScenario, name = 'Administrador'): Promise<FieldScenario> {
  const db = admin()
  const tag = randomUUID().slice(0, 8)
  const email = `admin-${tag}@teste.local`
  const password = `Teste-${randomUUID()}`
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await db.from('organization_members').insert({ organization_id: s.orgId, profile_id: data.user.id, role: 'admin',
    can_validate: true, can_publish: true, can_manage_users: true, created_by: s.userId }))
  check(await db.from('profiles').update({ full_name: `${name} ${tag} DEMONSTRATIVO` }).eq('id', data.user.id))
  return { ...s, userId: data.user.id, email, password }
}

/** Dia civil de São Paulo (a mesma regra da tela). */
function saoPauloToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date())
  return ['year', 'month', 'day'].map((t) => parts.find((p) => p.type === t)?.value).join('-')
}

/** Primeiros bytes do arquivo baixado (a Playwright guarda o download em disco). */
async function head(download: Download, size: number) {
  return readFileSync(await download.path()).subarray(0, size).toString('latin1')
}

test('PDF do RDO: fecha o RDO, gera o PDF e baixa pelo link assinado sem violação de CSP', async ({ browser, baseURL }) => {
  const field = await fieldScenario()
  const boss = await addAdmin(field)
  // Rascunho de hoje com clima e condição de trabalho nos dois turnos (exigidos para fechar).
  const client = await userClient(boss)
  const { error } = await client.rpc('save_daily_report_draft', {
    p_org: field.orgId, p_project: field.projectId, p_report: randomUUID(), p_date: saoPauloToday(), p_revision: 0,
    p_workforce: [{ id: randomUUID(), role_name: 'Equipe DEMONSTRATIVA', own_or_third: 'own', quantity: 2 }],
    p_morning: 'sun', p_afternoon: 'cloud', p_workable_morning: true, p_workable_afternoon: true,
  })
  if (error) throw error

  const context = await browser.newContext({ baseURL })
  const consoleViolations = await watchCsp(context)
  await signIn(context, boss)
  const page = await context.newPage()
  page.on('dialog', (d) => void d.accept())
  await page.goto(`/org/${field.orgId}/obras/${field.projectId}/rdo`)
  await page.getByRole('button', { name: 'Fechar RDO' }).click()
  await expect(page.getByRole('heading', { name: 'RDO fechado' })).toBeVisible({ timeout: 30_000 })

  await page.getByRole('button', { name: 'Gerar PDF' }).click()
  const ready = page.getByText(/^PDF pronto\./)
  const alert = page.getByRole('alert').filter({ hasText: NOT_CONFIGURED })
  await expect(ready.or(alert)).toBeVisible({ timeout: 90_000 })

  if (await alert.isVisible()) {
    // CI sem CLOUDFLARE_ACCOUNT_ID/CLOUDFLARE_API_TOKEN: a função responde 503 com orientação; a chamada a ela
    // (connect-src) e a mensagem não podem violar a CSP.
    test.info().annotations.push({ type: 'aviso', description: 'rdo-pdf sem credenciais de renderização: validada a mensagem 503, não o download.' })
  } else {
    // O #55 trocou "SHA-256 do PDF" por "Código de verificação do arquivo PDF (SHA-256)…": aceita os dois textos.
    await expect(page.getByText(/SHA-256/).first()).toBeVisible()
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Baixar PDF' }).click()])
    expect(download.suggestedFilename()).toMatch(/^rdo-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.pdf$/)
    expect(await head(download, 4)).toBe('%PDF')
  }
  expect(await violations(page), 'PDF do RDO').toEqual([])
  expect(consoleViolations, 'PDF do RDO (console)').toEqual([])
  await context.close()
})

test('exportação completa: admin solicita, gera os links assinados e baixa o ZIP sem violação de CSP', async ({ browser, baseURL }) => {
  const boss = await addAdmin(await fieldScenario())
  const context = await browser.newContext({ baseURL })
  const consoleViolations = await watchCsp(context)
  await signIn(context, boss)
  const page = await context.newPage()
  await page.goto(`/org/${boss.orgId}/exportar-dados`)
  await page.getByRole('button', { name: 'Solicitar exportação' }).click()

  // exact: a região sr-live também anuncia "Exportação de …: Pronta para baixar".
  const ready = page.getByText('Pronta para baixar', { exact: true })
  const alert = page.getByRole('alert').filter({ hasText: NOT_CONFIGURED })
  await expect(ready.or(alert)).toBeVisible({ timeout: 120_000 })

  // Com a origem configurada (o CI define DATA_EXPORT_ALLOWED_ORIGIN), o download do ZIP é obrigatório:
  // cair na mensagem 503 aqui é falha. O caminho alternativo só vale sem a variável (máquina local sem a função).
  const exportConfigured = Boolean(process.env.DATA_EXPORT_ALLOWED_ORIGIN)
  if (exportConfigured) await expect(alert, 'exportação configurada não pode responder 503').toBeHidden()
  if (!exportConfigured && await alert.isVisible()) {
    test.info().annotations.push({ type: 'aviso', description: 'data-export sem origem configurada: validada a mensagem 503, não o download.' })
  } else {
    await page.getByRole('button', { name: /^Gerar links da exportação/ }).click()
    const link = page.getByRole('link', { name: /^Baixar parte 1/ })
    await expect(link).toBeVisible()
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
    expect(download.suggestedFilename()).toMatch(/^parte-01-.*\.zip$/)
    expect(await head(download, 2)).toBe('PK')
    expect(statSync(await download.path()).size, 'ZIP não vazio').toBeGreaterThan(0)
    console.log(`[csp-fluxos] exportação: ZIP baixado (${download.suggestedFilename()}, ${statSync(await download.path()).size} bytes)`)
  }
  expect(await violations(page), 'exportação da empresa').toEqual([])
  expect(consoleViolations, 'exportação da empresa (console)').toEqual([])
  await context.close()
})

test('histórico de auditoria da obra: alteração aparece na linha do tempo sem violação de CSP', async ({ browser, baseURL }) => {
  const boss = await addAdmin(await fieldScenario(), 'Auditor')
  const { data: profile } = await admin().from('profiles').select('full_name').eq('id', boss.userId).single()
  const context = await browser.newContext({ baseURL })
  const consoleViolations = await watchCsp(context)
  await signIn(context, boss)
  const page = await context.newPage()
  await page.goto(`/org/${boss.orgId}/obras/${boss.projectId}`)
  await page.getByRole('textbox', { name: /^Nome( \(obrigatório\))?$/ })
    .fill(`Obra renomeada ${randomUUID().slice(0, 8)} DEMONSTRATIVO`)
  await page.getByRole('button', { name: 'Salvar obra' }).click()
  await expect(page.getByText('Obra salva.')).toBeVisible()

  await page.getByRole('link', { name: 'Histórico interno' }).click()
  await expect(page.getByRole('heading', { name: 'Histórico interno' })).toBeVisible()
  const timeline = page.getByRole('list', { name: 'Linha do tempo interna de auditoria da obra' })
  await expect(timeline.getByRole('listitem').filter({ hasText: `Por ${profile?.full_name}` })
    .filter({ hasText: 'Alterado' }).first()).toBeVisible()
  expect(await violations(page), 'auditoria da obra').toEqual([])
  expect(consoleViolations, 'auditoria da obra (console)').toEqual([])
  await context.close()
})

/** Empresa, obra e serviço concluído aguardando inspeção; engenheiro que valida; modelo de FVS publicado. */
async function qualityScenario(): Promise<FieldScenario & { templateName: string }> {
  const s = await fieldScenario()
  const rt = await addUser(s, 'engineer')
  const db = admin()
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await db.from('organization_members').update({ can_validate: true })
    .eq('organization_id', s.orgId).eq('profile_id', rt.userId))
  check(await db.from('wbs_nodes').update({ requires_inspection: true, op_status: 'finished',
    quality_status: 'awaiting_inspection', percent: 100 }).eq('id', s.nodeId))
  const client = createClient(process.env.E2E_SUPABASE_URL as string, process.env.E2E_ANON_KEY as string,
    { auth: { persistSession: false } })
  check(await client.auth.signInWithPassword({ email: rt.email, password: rt.password }))
  const templateName = `Alvenaria ${randomUUID().slice(0, 8)} (DEMONSTRATIVO)`
  const tpl = await client.rpc('create_inspection_template', { p_org: s.orgId, p_name: templateName })
  check(tpl)
  check(await client.rpc('save_inspection_template_draft', { p_template: tpl.data as string,
    p_items: [{ text: 'Prumo conferido' }, { text: 'Juntas preenchidas' }] }))
  check(await client.rpc('publish_inspection_template', { p_template: tpl.data as string }))
  return { ...rt, templateName }
}

test('NC com reinspeção: FVS reprovada, correção, ação corretiva, reinspeção aprovada sem violação de CSP', async ({ browser, baseURL }) => {
  const s = await qualityScenario()
  const context = await browser.newContext({ baseURL })
  const consoleViolations = await watchCsp(context)
  await signIn(context, s)
  const page = await context.newPage()
  page.on('dialog', (d) => void d.accept())
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/qualidade`)

  // 1ª tentativa: reprovada, abre a NC.
  await page.getByLabel('Modelo').selectOption({ label: `${s.templateName} (versão 1)` })
  await page.getByRole('button', { name: 'Iniciar FVS' }).click()
  const item1 = page.getByRole('group', { name: /^1\. Prumo conferido/ })
  const item2 = page.getByRole('group', { name: /^2\. Juntas preenchidas/ })
  await item1.getByLabel('Conforme', { exact: true }).check()
  await item2.getByLabel('Não conforme', { exact: true }).check()
  await item2.getByLabel('Descreva o problema').fill('Juntas abertas no trecho 2 (DEMONSTRATIVO)')
  await page.getByLabel(/^Motivo \(obrigatório/).fill('Juntas fora do padrão')
  await page.getByRole('button', { name: 'Reprovar FVS' }).click()
  await expect(page.getByText('FVS reprovada. A NC foi aberta.')).toBeVisible()

  // Correção e ação corretiva da NC; depois, pedido de reinspeção.
  await page.getByRole('button', { name: 'Iniciar correção' }).click()
  await expect(page.getByText('Serviço: Em correção.')).toBeVisible()
  await page.getByRole('textbox', { name: /^Ação corretiva/ }).fill('Refazer as juntas do trecho 2 (DEMONSTRATIVO)')
  await page.getByRole('button', { name: 'Salvar ação' }).click()
  await expect(page.getByText('Ação corretiva salva.')).toBeVisible()
  await page.getByRole('button', { name: 'Pedir reinspeção' }).click()
  await expect(page.getByText('Serviço: Aguardando reinspeção.')).toBeVisible()

  // 2ª tentativa (reinspeção): aprovada, a NC é resolvida.
  await page.getByLabel('Modelo').selectOption({ label: `${s.templateName} (versão 1)` })
  await page.getByRole('button', { name: 'Iniciar FVS' }).click()
  await page.getByRole('group', { name: /^1\. Prumo conferido/ }).getByLabel('Conforme', { exact: true }).check()
  await page.getByRole('group', { name: /^2\. Juntas preenchidas/ }).getByLabel('Conforme', { exact: true }).check()
  await page.getByRole('button', { name: 'Aprovar FVS' }).click()
  await expect(page.getByText('FVS aprovada e registrada.')).toBeVisible()
  await expect(page.getByText('Aprovado na FVS')).toBeVisible()

  const db = admin()
  const { data: fvs } = await db.from('inspections').select('status, attempt').eq('wbs_node_id', s.nodeId).order('attempt')
  expect(fvs?.map((i) => i.status)).toEqual(['rejected', 'approved'])
  const { data: ncs } = await db.from('nonconformities').select('status').eq('wbs_node_id', s.nodeId)
  expect(ncs).toEqual([{ status: 'resolved' }])
  expect(await violations(page), 'NC com reinspeção').toEqual([])
  expect(consoleViolations, 'NC com reinspeção (console)').toEqual([])
  await context.close()
})
