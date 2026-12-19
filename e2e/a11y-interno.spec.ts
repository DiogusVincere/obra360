// Brief A11Y-01: telas internas usadas em campo, em celular emulado (Pixel 7), sem violação WCAG 2.x A/AA
// serious ou critical no @axe-core/playwright. Mesmo critério do portal (portal-cliente.spec.ts).
import AxeBuilder from '@axe-core/playwright'
import { createClient } from '@supabase/supabase-js'
import { expect, test, type Page } from '@playwright/test'
import { addUser, admin, fieldScenario, signIn, type FieldScenario } from './support'

async function expectNoSevereAxeViolations(page: Page, label: string) {
  // Botão recém-liberado muda de cor em 120 ms (base.css): medir no meio da transição dá um contraste que não existe.
  await page.waitForFunction(() => !document.getAnimations().some((a) => a instanceof CSSTransition))
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  const severe = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  const summary = severe.map((v) => `${v.id} (${v.impact}): ${v.help}\n${v.nodes.map((n) => `  ${n.target.join(' ')}`).join('\n')}`)
  expect(severe, `Violações WCAG serious/critical em ${label}:\n${summary.join('\n')}`).toEqual([])
}

/** JPEG real gerado no navegador, sem EXIF (só para a galeria do serviço ter uma foto). */
async function demoJpeg(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 480
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
    ctx.fillStyle = '#2d6a4f'
    ctx.fillRect(0, 0, 640, 480)
    ctx.fillStyle = '#fff'
    ctx.font = '48px sans-serif'
    ctx.fillText('DEMONSTRATIVO', 120, 260)
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1] as string
  })
  return { name: 'IMG_A11Y.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') }
}

/** Serviço aguardando inspeção e modelo de FVS publicado pelo engenheiro do cenário. */
async function prepareInspection(s: FieldScenario) {
  const db = admin()
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await db.from('organization_members').update({ role: 'engineer', can_validate: true })
    .eq('organization_id', s.orgId).eq('profile_id', s.userId))
  check(await db.from('wbs_nodes').update({ requires_inspection: true }).eq('id', s.nodeId))
  check(await db.from('wbs_nodes').update({ op_status: 'finished', quality_status: 'awaiting_inspection', percent: 100 })
    .eq('id', s.nodeId))
  const rt = createClient(process.env.E2E_SUPABASE_URL as string, process.env.E2E_ANON_KEY as string,
    { auth: { persistSession: false } })
  check(await rt.auth.signInWithPassword({ email: s.email, password: s.password }))
  const templateName = `Alvenaria A11Y (DEMONSTRATIVO)`
  const tpl = await rt.rpc('create_inspection_template', { p_org: s.orgId, p_name: templateName })
  check(tpl)
  check(await rt.rpc('save_inspection_template_draft', { p_template: tpl.data as string,
    p_items: [{ text: 'Prumo conferido' }, { text: 'Juntas preenchidas', requires_photo: true }] }))
  check(await rt.rpc('publish_inspection_template', { p_template: tpl.data as string }))
  return templateName
}

test('telas de campo da equipe: 0 violações WCAG serious/critical no celular', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  const base = `/org/${s.orgId}/obras/${s.projectId}`

  await page.goto(`/org/${s.orgId}`)
  await expect(page.getByText(/Obra .* DEMONSTRATIVO/).first()).toBeVisible()
  await expectNoSevereAxeViolations(page, 'lista de obras')

  await page.goto(base)
  await expect(page.getByText(/Obra .* DEMONSTRATIVO/).first()).toBeVisible()
  // O nome da obra aparece antes dos blocos da tela: espera o último bloco para analisar a tela cheia.
  await expect(page.getByText('Nenhum documento encontrado.')).toBeVisible()
  // Trilha de ciência é só de administrador e engenheiro; este usuário ainda é colaborador.
  await expect(page.getByRole('heading', { name: 'Ciência do cliente' })).toHaveCount(0)
  await expectNoSevereAxeViolations(page, 'obra (colaborador)')

  await page.goto(`${base}/eap`)
  const service = page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })
  await expect(service).toBeVisible()
  await page.getByTestId(`foto-rapida-${s.nodeId}`).setInputFiles(await demoJpeg(page))
  await expect(page.getByText('Foto enviada.')).toBeVisible()
  await expectNoSevereAxeViolations(page, 'EAP/serviços')

  await service.click()
  await expect(page.getByRole('region', { name: 'Fotos do serviço' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Fotos do serviço' }).getByRole('button', { name: /^Abrir foto de / }).first()).toBeVisible()
  await expectNoSevereAxeViolations(page, 'fotos do serviço')

  await page.goto(`${base}/rdo`)
  await page.getByLabel('Clima · Manhã').selectOption('sun')
  await page.getByRole('button', { name: 'Adicionar função' }).click()
  await page.getByLabel('Função', { exact: true }).fill('Equipe DEMONSTRATIVA')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText('Rascunho salvo.', { exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: 'RDOs recentes' })).toBeVisible()
  await expectNoSevereAxeViolations(page, 'RDO (lista e rascunho do dia)')

  const templateName = await prepareInspection(s)
  // A partir daqui o usuário é engenheiro: a tela da obra passa a ter a trilha de ciência.
  await page.goto(base)
  await expect(page.getByText('Nenhum aviso ou relatório publicado.')).toBeVisible()
  await expect(page.getByText('Nenhum documento encontrado.')).toBeVisible()
  await expectNoSevereAxeViolations(page, 'obra (engenheiro)')

  await page.goto(`${base}/qualidade`)
  await expect(page.getByText('Aguardando inspeção')).toBeVisible()
  await expectNoSevereAxeViolations(page, 'qualidade (fila de inspeção)')
  await page.getByLabel('Modelo').selectOption({ label: `${templateName} (versão 1)` })
  await page.getByRole('button', { name: 'Iniciar FVS' }).click()
  await expect(page.getByRole('group', { name: /^1\. Prumo conferido/ })).toBeVisible()
  await expectNoSevereAxeViolations(page, 'FVS em preenchimento')

  // Sem resposta do servidor: as telas com as obras guardadas no aparelho (OFFLINE-03).
  await page.route('**/rest/v1/organization_members*', (route) => route.abort('internetdisconnected'))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Obras guardadas neste aparelho' })).toBeVisible()
  await expectNoSevereAxeViolations(page, 'início sem rede (obras guardadas)')
  await page.goto(base)
  await expect(page.getByRole('heading', { name: 'Obra guardada neste aparelho' })).toBeVisible()
  await expectNoSevereAxeViolations(page, 'obra sem rede')
})

test('membros da empresa: 0 violações WCAG serious/critical no celular', async ({ context, page }) => {
  const s = await fieldScenario()
  const manager = await addUser(s, 'engineer')
  const check = (r: { error: unknown }) => { if (r.error) throw r.error }
  check(await admin().from('organization_members').update({ role: 'admin' })
    .eq('organization_id', s.orgId).eq('profile_id', manager.userId))
  await signIn(context, manager)
  await page.goto(`/org/${s.orgId}/membros`)
  await expect(page.getByText('(você)')).toBeVisible()
  await expectNoSevereAxeViolations(page, 'membros')
})
