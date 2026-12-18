// PERF-01: Lighthouse (perfil mobile padrão: celular emulado e rede 4G lenta simulada) em 2 páginas do portal,
// com o cliente DEMONSTRATIVO já logado. Grava JSON/HTML e um resumo em lighthouse/; as notas só são reportadas.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium, expect, test } from '@playwright/test'
import { createPortalScenario } from '../portal-scenario'
import { signIn } from '../support'

const OUT = 'lighthouse'
const DEBUG_PORT = 9222
type Lhr = {
  finalDisplayedUrl: string
  categories: Record<'performance' | 'accessibility', { score: number | null }>
  audits: Record<string, { numericValue?: number; details?: { data?: string; items?: Array<{ url: string; transferSize?: number }> } }>
}

test.setTimeout(360_000)

test('Lighthouse mobile do portal logado (só reporta)', async ({ baseURL }) => {
  fs.mkdirSync(OUT, { recursive: true })
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lighthouse-portal-'))
  // 1) Playwright entra como o cliente num perfil persistente e fecha: a sessão fica gravada no localStorage do perfil.
  const context = await chromium.launchPersistentContext(profile)
  const page = context.pages()[0] ?? await context.newPage()
  await page.goto(baseURL as string)
  const s = await createPortalScenario(page)
  await signIn(context, s.clientA1)
  const targets: Array<[string, string, string | RegExp]> = [
    ['lista-de-obras', '/portal/obras', /Obra A1 .* DEMONSTRATIVO/],
    ['resumo-da-obra', `/portal/obras/${s.projectA1Id}`, 'Estacas conferidas pelo engenheiro DEMONSTRATIVO'],
  ]
  for (const [, route, text] of targets) {
    await page.goto(route)
    await expect(page.getByText(text).first()).toBeVisible()
  }
  await context.close()

  // 2) Para cada página, um Chromium à parte (sem o Playwright ligado nele) com o mesmo perfil e o cache HTTP apagado;
  //    o Lighthouse se conecta pela porta e mede com a sessão já no localStorage.
  const rows: string[] = []
  for (const [name, route] of targets) {
    for (const dir of ['Default/Cache', 'Default/Code Cache']) fs.rmSync(path.join(profile, dir), { recursive: true, force: true })
    const browser = spawn(chromium.executablePath(), [`--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`,
      '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', 'about:blank'], { stdio: 'ignore' })
    const exited = new Promise((resolve) => browser.once('exit', resolve))
    try {
      await expect.poll(() => fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`).then((r) => r.ok).catch(() => false),
        { timeout: 30_000 }).toBe(true)
      // Versão exata no package-lock (devDependency): sem baixar do registro na hora do teste.
      execFileSync('npx', ['--no-install', 'lighthouse', `${baseURL}${route}`, `--port=${DEBUG_PORT}`,
        '--disable-storage-reset', '--only-categories=performance,accessibility', '--output=json', '--output=html',
        `--output-path=${OUT}/${name}`, '--quiet'], { stdio: 'inherit', shell: process.platform === 'win32', timeout: 180_000 })
    } finally {
      browser.kill()
      await exited
    }
    const lhr = JSON.parse(fs.readFileSync(`${OUT}/${name}.report.json`, 'utf8')) as Lhr
    // Medir a tela de login não vale: a sessão precisa ter chegado à página.
    expect(lhr.finalDisplayedUrl, `${name} caiu fora do portal`).toContain(route)
    const score = (v: number | null) => (v === null ? '—' : String(Math.round(v * 100)))
    const lcp = lhr.audits['largest-contentful-paint']?.numericValue
    const requests = lhr.audits['network-requests']?.details?.items ?? []
    const kb = (match: RegExp) => Math.round(requests.filter((r) => match.test(r.url))
      .reduce((sum, r) => sum + (r.transferSize ?? 0), 0) / 1024)
    // Captura final do Lighthouse, para comparar o visual antes/depois nos PRs de desempenho.
    const shot = lhr.audits['final-screenshot']?.details?.data
    if (shot) fs.writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(shot.split(',')[1] as string, 'base64'))
    rows.push(`| ${name} | ${score(lhr.categories.performance.score)} | ${score(lhr.categories.accessibility.score)} | ${
      lcp === undefined ? '—' : `${(lcp / 1000).toFixed(2)} s`} | ${kb(/\.(woff2?|ttf|otf)(\?|$)/)} KB | ${kb(/./)} KB |`)
  }
  const summary = ['| Página | Performance | Acessibilidade | LCP | Fontes | Transferido |', '|---|---|---|---|---|---|', ...rows].join('\n')
  fs.writeFileSync(`${OUT}/resumo.md`, `${summary}\n`)
  console.log(summary)
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Lighthouse do portal (mobile, build de produção)\n\n${summary}\n`)
  }
})
