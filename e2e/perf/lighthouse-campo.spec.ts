// PERF-04: modo campo do colaborador (celular fraco, rede ruim). Lighthouse mobile (mediana de 3 rodadas) em lista de
// serviços, foto do serviço e RDO do dia (só reporta), e o tempo até poder fotografar com 4G lento + CPU 4x, que tem
// guarda: mediana acima de PHOTO_MAX_S falha o job (5,6 s medidos no #38 e no ensaio #31 depois da correção; folga até 6,5 s).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium, devices, expect, test, type Page } from '@playwright/test'
import { fieldScenario, signIn } from '../support'
import { lighthouseTable, report, RUNS } from './lighthouse'

test.setTimeout(1_200_000)

/** Teto da mediana do tempo até o botão Foto (s). PERF_PHOTO_MAX_S muda o teto sem editar o teste. */
const PHOTO_MAX_S = Number(process.env.PERF_PHOTO_MAX_S ?? 6.5)

/** JPEG DEMONSTRATIVO gerado pelo navegador, para a galeria do serviço ter uma foto. */
async function demoJpeg(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = 1200
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
    ctx.fillStyle = '#5b7f95'
    ctx.fillRect(0, 0, 1600, 1200)
    ctx.fillStyle = '#fff'
    ctx.font = '120px sans-serif'
    ctx.fillText('DEMONSTRATIVO', 200, 650)
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1] as string
  })
  return { name: 'campo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') }
}

test('Lighthouse mobile do modo campo (só reporta) e tempo até poder fotografar (falha acima do teto)', async ({ baseURL }) => {
  const s = await fieldScenario()
  const eap = `/org/${s.orgId}/obras/${s.projectId}/eap`
  const photoButton = { name: 'Tirar foto de Alvenaria DEMONSTRATIVO' }

  // 1) Tempo até poder fotografar: aparelho sem cache, 4G lento e CPU 4x (o mesmo perfil do Lighthouse, aplicado
  //    pelo DevTools). Conta da navegação até o botão "Foto" do serviço habilitado: é o 1º dos 3 toques
  //    (os outros 2 são o disparo e a confirmação da câmera do aparelho).
  const browser = await chromium.launch()
  const times: number[] = []
  for (let run = 1; run <= RUNS; run++) {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL })
    await signIn(context, s)
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 562.5,
      downloadThroughput: (1474.56 * 1024) / 8, uploadThroughput: (675 * 1024) / 8 })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    // Waterfall (última rodada): cada requisição com início e fim relativos à navegação, para achar o que atrasa.
    const reqs = new Map<object, { url: string; start: number; end?: number; size?: number }>()
    page.on('request', (r) => reqs.set(r, { url: r.url(), start: Date.now() }))
    page.on('requestfinished', (r) => { const e = reqs.get(r); if (e) e.end = Date.now() })
    page.on('requestfailed', (r) => { const e = reqs.get(r); if (e) e.end = Date.now() })
    const start = Date.now()
    await page.goto(eap, { waitUntil: 'commit' })
    await expect(page.getByRole('button', photoButton)).toBeEnabled({ timeout: 60_000 })
    const done = Date.now()
    times.push((done - start) / 1000)
    if (run === RUNS) {
      const short = (u: string) => u.replace(/^https?:\/\/[^/]+/, '').replace(/\?.*/, (q) => q.length > 50 ? `${q.slice(0, 50)}…` : q)
      const rows = [...reqs.values()].filter((r) => r.start <= done).sort((a, b) => a.start - b.start)
        .map((r) => `| ${r.start - start} | ${r.end ? r.end - start : '—'} | ${r.end ? r.end - r.start : '—'} | \`${short(r.url)}\` |`)
      report('Waterfall até o botão "Foto" habilitado (última rodada; ms desde a navegação)',
        `Botão habilitado em ${done - start} ms.\n\n| Início | Fim | Duração | Requisição |\n|---|---|---|---|\n${rows.join('\n')}`)
    }
    await context.close()
  }
  await browser.close()
  const sorted = [...times].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)] as number
  report('Tempo até poder fotografar (modo campo; 4G lento + CPU 4x; aparelho sem cache)',
    `| Medida | Mediana | Teto | Rodadas |\n|---|---|---|---|\n| Abrir a EAP até o botão "Foto" do serviço habilitado | ${
      median.toFixed(2)} s | ${PHOTO_MAX_S.toFixed(1)} s | ${times.map((t) => `${t.toFixed(2)} s`).join(' / ')} |`)
  // Guarda de regressão (PERF-04): o waterfall acima mostra o que atrasou (consulta em série, arquivos a mais).
  expect(median, `Tempo até o botão Foto acima do teto (ver o waterfall no relatório do Lighthouse)`).toBeLessThanOrEqual(PHOTO_MAX_S)

  // Bissecção de desempenho: só o tempo até a foto (sem as rodadas do Lighthouse).
  if (process.env.PERF_ONLY_PHOTO) return

  // 2) Lighthouse: o colaborador entra num perfil persistente, tira uma foto pelo app (a galeria do serviço fica com
  //    ela) e abre as 3 telas; a sessão e a cópia do aparelho ficam no perfil.
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lighthouse-campo-'))
  const context = await chromium.launchPersistentContext(profile, { ...devices['Pixel 7'] })
  const page = context.pages()[0] ?? await context.newPage()
  await signIn(context, s)
  await page.goto(`${baseURL}${eap}`)
  await page.getByTestId(`foto-rapida-${s.nodeId}`).setInputFiles(await demoJpeg(page))
  await expect(page.getByText('Foto enviada.')).toBeVisible({ timeout: 60_000 })
  const targets: Array<[string, string, string]> = [
    ['lista-de-servicos', eap, 'Alvenaria DEMONSTRATIVO'],
    ['foto-do-servico', `${eap}?servico=${s.nodeId}`, 'Fotos'],
    ['rdo-do-dia', `/org/${s.orgId}/obras/${s.projectId}/rdo`, 'Salvar rascunho'],
  ]
  for (const [, route, text] of targets) {
    await page.goto(`${baseURL}${route}`)
    await expect(page.getByText(text).first()).toBeVisible({ timeout: 60_000 })
  }
  await context.close()
  report('Lighthouse do modo campo (mobile, build de produção)',
    await lighthouseTable(baseURL as string, profile, targets.map(([name, route]) => [name, route])))
})
