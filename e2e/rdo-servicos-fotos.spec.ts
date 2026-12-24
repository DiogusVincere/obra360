// US-22: serviços da EAP e fotos do dia no RDO, pela fila offline (ADR-0003). Dados DEMONSTRATIVOS.
// Foto do serviço no campo: toque em "Foto" na linha do serviço (1), disparo da câmera (2) e confirmação do aparelho (3).
import { expect, test, type Page } from '@playwright/test'
import { withExif } from '../src/features/photos/exif.fixture'
import { admin, fieldScenario, signIn, userClient, type FieldScenario } from './support'

const rdoPath = (s: FieldScenario) => `/org/${s.orgId}/obras/${s.projectId}/rdo`

/** JPEG real (gerado pelo navegador) com EXIF de câmera: data e GPS DEMONSTRATIVOS. */
async function cameraJpeg(page: Page, seed: number) {
  const base64 = await page.evaluate((n) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = 1200
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
    ctx.fillStyle = `hsl(${(n * 53) % 360} 60% 50%)`
    ctx.fillRect(0, 0, 1600, 1200)
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1] as string
  }, seed)
  const bytes = withExif(new Uint8Array(Buffer.from(base64, 'base64')),
    { dateTime: '2026:12:03 09:15:00', lat: -23.55052, lon: -46.633308 })
  return { name: `IMG_${seed}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(bytes) }
}

async function serverState(s: FieldScenario) {
  // As tabelas do RDO só se leem como equipe da obra (a chave de serviço não tem acesso).
  const user = await userClient(s)
  const [services, photos, attachments] = await Promise.all([
    user.from('daily_report_services').select('wbs_node_id, node_name, note').eq('project_id', s.projectId),
    user.from('daily_report_photos').select('attachment_id').eq('project_id', s.projectId),
    admin().from('attachments').select('id, upload_status').eq('project_id', s.projectId).eq('kind', 'photo'),
  ])
  for (const result of [services, photos, attachments]) if (result.error) throw result.error
  return { services: services.data!, photos: photos.data!, attachments: attachments.data! }
}

test('serviço e foto do dia salvos sem rede sincronizam uma única vez, mesmo com o rascunho indo antes da foto', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.goto(rdoPath(s))
  await expect(page.getByLabel('Serviço da EAP')).toBeVisible()
  const photo = await cameraJpeg(page, 1)

  await context.setOffline(true)
  await page.getByLabel('Clima · Manhã').selectOption('sun')
  await page.getByLabel('Clima · Tarde').selectOption('cloud')
  await page.getByRole('button', { name: 'Adicionar função' }).click()
  await page.getByLabel('Função', { exact: true }).fill('Equipe DEMONSTRATIVA')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText(/Rascunho salvo neste aparelho/)).toBeVisible()

  // Segundo salvamento troca o conteúdo do mesmo envio (que fica na frente da foto na fila).
  await page.getByLabel('Serviço da EAP').selectOption({ label: 'Alvenaria DEMONSTRATIVO' })
  await page.getByRole('button', { name: 'Adicionar serviço' }).click()
  await page.getByLabel('Observação do serviço').fill('Eixo A DEMONSTRATIVO')
  await page.getByTestId(`foto-rapida-${s.nodeId}`).setInputFiles(photo)
  await expect(page.getByTestId('rdo-fotos')).toContainText('1 foto(s)')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText(/Rascunho salvo neste aparelho/)).toBeVisible()

  // Ordem dos envios ao voltar a rede: o rascunho sai antes da foto.
  const sent: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'POST') return
    if (r.url().includes('/rest/v1/rpc/save_daily_report_draft')) sent.push('rascunho')
    else if (r.url().includes('/functions/v1/project-photo')) sent.push('foto')
  })
  await context.setOffline(false)
  await page.evaluate("window.dispatchEvent(new Event('online'))")
  await expect(page.getByTestId('sync-indicator')).toContainText('Tudo enviado', { timeout: 60000 })
  expect(sent.indexOf('rascunho'), `ordem: ${sent.join(', ')}`).toBeGreaterThanOrEqual(0)
  expect(sent.indexOf('foto'), `ordem: ${sent.join(', ')}`).toBeGreaterThan(sent.indexOf('rascunho'))
  const state = await serverState(s)
  expect(state.services).toEqual([{ wbs_node_id: s.nodeId, node_name: 'Alvenaria DEMONSTRATIVO', note: 'Eixo A DEMONSTRATIVO' }])
  expect(state.attachments).toHaveLength(1)
  expect(state.attachments[0]?.upload_status).toBe('complete')
  expect(state.photos).toEqual([{ attachment_id: state.attachments[0]?.id }])

  // Reabrir o RDO mostra serviço e foto vindos do servidor, e salvar de novo não duplica nada.
  await page.reload()
  await expect(page.getByLabel('Observação do serviço')).toHaveValue('Eixo A DEMONSTRATIVO')
  await expect(page.getByTestId('rdo-fotos')).toContainText('1 foto(s)')
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  await expect(page.getByText('Rascunho salvo.', { exact: true })).toBeVisible()
  const again = await serverState(s)
  expect(again.services).toHaveLength(1)
  expect(again.photos).toHaveLength(1)
})
