// PERF-01: Lighthouse (perfil mobile padrão: celular emulado e rede 4G lenta simulada) em 2 páginas do portal,
// com o cliente DEMONSTRATIVO já logado. Grava JSON/HTML e um resumo em lighthouse/; as notas só são reportadas.
import { execFileSync } from 'node:child_process'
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
  audits: Record<string, { numericValue?: number }>
}

test.setTimeout(360_000)

test('Lighthouse mobile do portal logado (só reporta)', async ({ baseURL }) => {
  fs.mkdirSync(OUT, { recursive: true })
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lighthouse-portal-'))
  // Perfil persistente com porta de depuração: o Lighthouse abre a aba no mesmo perfil e acha a sessão no localStorage.
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', args: [`--remote-debugging-port=${DEBUG_PORT}`],
  })
  try {
    const page = context.pages()[0] ?? await context.newPage()
    await page.goto(baseURL as string)
    const s = await createPortalScenario(page)
    await signIn(context, s.clientA1)
    const targets: Array<[string, string, string | RegExp]> = [
      ['lista-de-obras', '/portal/obras', /Obra A1 .* DEMONSTRATIVO/],
      ['resumo-da-obra', `/portal/obras/${s.projectA1Id}`, 'Estacas conferidas pelo engenheiro DEMONSTRATIVO'],
    ]
    // Confere o login e grava a sessão no perfil antes de medir.
    for (const [, route, text] of targets) {
      await page.goto(route)
      await expect(page.getByText(text).first()).toBeVisible()
    }
    const cdp = await context.newCDPSession(page)
    const rows: string[] = []
    for (const [name, route] of targets) {
      await cdp.send('Network.clearBrowserCache')
      execFileSync('npx', ['--yes', 'lighthouse@12', `${baseURL}${route}`, `--port=${DEBUG_PORT}`,
        '--disable-storage-reset', '--only-categories=performance,accessibility', '--output=json', '--output=html',
        `--output-path=${OUT}/${name}`, '--quiet'], { stdio: 'inherit', shell: process.platform === 'win32' })
      const lhr = JSON.parse(fs.readFileSync(`${OUT}/${name}.report.json`, 'utf8')) as Lhr
      // Medir a tela de login não vale: a sessão precisa ter chegado à página.
      expect(lhr.finalDisplayedUrl, `${name} caiu fora do portal`).toContain(route)
      const score = (v: number | null) => (v === null ? '—' : String(Math.round(v * 100)))
      const lcp = lhr.audits['largest-contentful-paint']?.numericValue
      rows.push(`| ${name} | ${score(lhr.categories.performance.score)} | ${score(lhr.categories.accessibility.score)} | ${
        lcp === undefined ? '—' : `${(lcp / 1000).toFixed(2)} s`} |`)
    }
    const summary = ['| Página | Performance | Acessibilidade | LCP |', '|---|---|---|---|', ...rows].join('\n')
    fs.writeFileSync(`${OUT}/resumo.md`, `${summary}\n`)
    console.log(summary)
    if (process.env.GITHUB_STEP_SUMMARY) {
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Lighthouse do portal (mobile, build de produção)\n\n${summary}\n`)
    }
  } finally {
    await context.close()
  }
})
