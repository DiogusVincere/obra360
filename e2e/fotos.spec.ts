// US-15/16/17 e plano de testes §4 e §5: foto em 3 toques, 20 fotos offline sobrevivem ao fechar a aba e sobem
// sem duplicar, envio interrompido retoma, original de serviço oculto preservado e cliente baixa foto sem GPS.
import { createHash } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { hasMetadata } from '../supabase/functions/_shared/image'
import { withExif } from '../src/features/photos/exif.fixture'
import { addUser, admin, fieldScenario, signIn, userClient, type FieldScenario } from './support'

const API = /127\.0\.0\.1:\d+\/(rest|auth|functions)\//
const PHOTO_FN = /\/functions\/v1\/project-photo/
// Mesma origem do app em teste (playwright.config.ts): outra porta de E2E não recebe 403 da função.
const ORIGIN = `http://localhost:${process.env.E2E_PORT ?? 5183}`

/** JPEG real (gerado pelo navegador) com EXIF de câmera: data e GPS DEMONSTRATIVOS. */
async function cameraJpeg(page: Page, seed: number) {
  const base64 = await page.evaluate((n) => {
    const canvas = document.createElement('canvas')
    canvas.width = 2400
    canvas.height = 1800
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
    ctx.fillStyle = `hsl(${(n * 37) % 360} 60% 50%)`
    ctx.fillRect(0, 0, 2400, 1800)
    ctx.fillStyle = '#fff'
    ctx.font = '200px sans-serif'
    ctx.fillText(`DEMO ${n}`, 200, 900)
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1] as string
  }, seed)
  const bytes = withExif(new Uint8Array(Buffer.from(base64, 'base64')),
    { dateTime: '2026:12:03 09:15:00', lat: -23.55052, lon: -46.633308 })
  return { name: `IMG_${seed}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(bytes) }
}

const sha256 = (b: Buffer | Uint8Array) => createHash('sha256').update(b).digest('hex')

async function openWbs(page: Page, s: FieldScenario) {
  await page.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true })).toBeVisible()
}

async function photos(s: FieldScenario) {
  const { data, error } = await admin().from('attachments')
    .select('id, sha256_original, sha256_stored, storage_key, original_key, captured_at, uploaded_at, is_hidden_work')
    .eq('project_id', s.projectId).eq('kind', 'photo')
  if (error) throw error
  return data
}

test('painel do item: foco ao abrir e fechar, Escape e sem rolagem lateral em 320 px', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await page.setViewportSize({ width: 320, height: 640 })
  await openWbs(page, s)
  const toggle = page.locator(`#wbs-item-${s.nodeId}`)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator(`#wbs-painel-titulo-${s.nodeId}`)).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(toggle).toBeFocused()
  await toggle.click()
  await page.getByRole('button', { name: 'Fechar item' }).click()
  await expect(toggle).toBeFocused()
})

test('foto em 3 toques: registra hash, hora da câmera e hora do servidor; GPS só na coluna restrita', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await openWbs(page, s)
  const file = await cameraJpeg(page, 1)
  // Toque 1: "Foto" na linha do serviço abre a câmera (seletor de arquivo). Toques 2 e 3 são da câmera do aparelho.
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByTestId(`foto-rapida-${s.nodeId}`).locator('..').getByRole('button', { name: /^Tirar foto de / }).click(),
  ])
  await chooser.setFiles(file)
  await expect(page.getByText('Foto enviada.')).toBeVisible()

  const [photo] = await photos(s)
  expect(photo?.sha256_original).toBe(sha256(file.buffer))
  expect(photo?.captured_at).toBe('2026-12-03T12:15:00+00:00')
  expect(photo?.uploaded_at).toBeTruthy()
  const { data: display } = await admin().storage.from('org-files').download(photo?.storage_key as string)
  const bytes = new Uint8Array(await (display as Blob).arrayBuffer())
  expect(sha256(bytes)).toBe(photo?.sha256_stored)
  expect(hasMetadata(bytes)).toBe(false)
  const { data: location } = await admin().from('attachment_locations').select('latitude, longitude')
    .eq('attachment_id', photo?.id as string).single()
  expect(Number(location?.latitude)).toBeCloseTo(-23.5505, 3)
})

test('20 fotos offline sobrevivem ao fechar a aba e sobem sem duplicar', async ({ context, page }) => {
  test.setTimeout(120_000)
  const s = await fieldScenario()
  await signIn(context, s)
  await openWbs(page, s)
  const files = []
  for (let i = 0; i < 20; i++) files.push(await cameraJpeg(page, 100 + i))

  await context.setOffline(true)
  for (const file of files) {
    await page.getByTestId(`foto-rapida-${s.nodeId}`).setInputFiles(file)
    await expect(page.getByText(/Foto salva no aparelho/)).toBeVisible()
    await expect(page.getByRole('button', { name: /Tirar foto de Alvenaria/ })).toBeEnabled()
  }
  await expect(page.getByTestId('sync-indicator')).toContainText('20 itens salvos no aparelho')

  await page.close()
  await context.setOffline(false)
  const reopened = await context.newPage()
  await reopened.route(API, (route) => route.abort('internetdisconnected'))
  await reopened.goto(`/org/${s.orgId}/obras/${s.projectId}/eap`)
  await expect(reopened.getByTestId('sync-indicator')).toContainText('20 itens salvos no aparelho')

  await reopened.unroute(API)
  await reopened.evaluate("window.dispatchEvent(new Event('online'))")
  await expect(reopened.getByTestId('sync-indicator')).toContainText('Tudo enviado', { timeout: 60_000 })
  const list = await photos(s)
  expect(list).toHaveLength(20)
  expect(new Set(list.map((p) => p.sha256_original))).toEqual(new Set(files.map((f) => sha256(f.buffer))))
})

test('envio interrompido depois de o servidor gravar: reenvio confirma sem duplicar', async ({ context, page }) => {
  const s = await fieldScenario()
  await signIn(context, s)
  await openWbs(page, s)
  let cut = true
  await page.route(PHOTO_FN, async (route) => {
    if (route.request().method() !== 'POST' || !cut) return route.continue()
    cut = false
    await route.fetch()   // o servidor recebe e grava…
    await route.abort('connectionreset')   // …mas a resposta não chega ao aparelho.
  })
  await page.getByTestId(`foto-rapida-${s.nodeId}`).setInputFiles(await cameraJpeg(page, 7))
  await expect(page.getByText(/Foto salva no aparelho/)).toBeVisible()
  await page.getByRole('button', { name: 'Enviar agora' }).click()
  await expect(page.getByTestId('sync-indicator')).toContainText('Tudo enviado')
  expect(await photos(s)).toHaveLength(1)
})

test('serviço oculto preserva o original (restrito) e o cliente baixa foto publicada sem GPS', async ({ context, page }) => {
  const s = await fieldScenario()
  const engineer = await addUser(s, 'engineer')
  const client = await addUser(s, 'client')
  await signIn(context, engineer)
  await openWbs(page, s)
  await page.getByRole('button', { name: 'Alvenaria DEMONSTRATIVO', exact: true }).click()
  // Serviço oculto sem local: a câmera nem abre (a foto não se perde depois de tirada).
  let chooser = 0
  page.on('filechooser', () => { chooser++ })
  await page.getByLabel(/Serviço oculto/).check()
  await page.getByRole('region', { name: 'Fotos do serviço' }).getByRole('button', { name: 'Tirar foto', exact: true }).click()
  await expect(page.getByLabel(/Local \(pavimento/)).toBeFocused()
  expect(chooser).toBe(0)
  await page.getByLabel(/Local \(pavimento/).fill('Térreo · banheiro · parede hidráulica')
  await page.getByRole('region', { name: 'Fotos do serviço' }).getByLabel('Visível ao cliente', { exact: true }).check()
  const file = await cameraJpeg(page, 9)
  await page.getByTestId('foto-detalhada').setInputFiles(file)
  await expect(page.getByText('Foto enviada.')).toBeVisible()
  await expect(page.getByText('serviço oculto', { exact: true })).toBeVisible()

  const [photo] = await photos(s)
  expect(photo?.is_hidden_work).toBe(true)
  const { data: original } = await admin().storage.from('org-files').download(photo?.original_key as string)
  expect(sha256(new Uint8Array(await (original as Blob).arrayBuffer()))).toBe(sha256(file.buffer))

  // Cliente: abre a display publicada (sem EXIF/GPS) e não consegue o original.
  const portal = await userClient(client)
  const hidden = await portal.functions.invoke('project-photo', {
    body: { attachmentId: photo?.id, variant: 'display' }, headers: { Origin: ORIGIN },
  })
  // Serviço ainda não visível ao cliente: a foto publicada não abre.
  expect((hidden.error as { context?: Response })?.context?.status).toBe(404)
  const shown = await admin().from('wbs_nodes').update({ visible_to_client: true }).eq('id', s.nodeId)
  expect(shown.error).toBeNull()
  const { data: link, error } = await portal.functions.invoke<{ path: string }>('project-photo', {
    body: { attachmentId: photo?.id, variant: 'display', download: true }, headers: { Origin: ORIGIN },
  })
  expect(error).toBeNull()
  const downloaded = new Uint8Array(await (await fetch(new URL(link?.path as string, process.env.E2E_SUPABASE_URL))).arrayBuffer())
  expect(downloaded.length).toBeGreaterThan(100)
  expect(hasMetadata(downloaded)).toBe(false)
  const denied = await portal.functions.invoke('project-photo', {
    body: { attachmentId: photo?.id, variant: 'original' }, headers: { Origin: ORIGIN },
  })
  expect((denied.error as { context?: Response })?.context?.status).toBe(404)
  const { data: gps } = await portal.from('attachment_locations').select('latitude')
  expect(gps).toEqual([])
})
