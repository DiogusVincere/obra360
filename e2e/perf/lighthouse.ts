// Lighthouse mobile (perfil padrão: celular emulado, 4G lento simulado, CPU 4x) com sessão já gravada num perfil
// persistente do Chromium. Usado pelo portal (PERF-01/03) e pelo modo campo (PERF-04). Só reporta as notas.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { chromium, expect } from '@playwright/test'

export const OUT = 'lighthouse'
const DEBUG_PORT = 9222
export const RUNS = 3

type Lhr = {
  finalDisplayedUrl: string
  categories: Record<'performance' | 'accessibility', { score: number | null }>
  audits: Record<string, { numericValue?: number; details?: { data?: string; items?: Array<{ url: string; transferSize?: number }> } }>
}

/** Mede cada página RUNS vezes, cada rodada num Chromium à parte com o perfil logado e o cache HTTP apagado. */
export async function lighthouseTable(baseURL: string, profile: string, targets: Array<[name: string, route: string]>) {
  fs.mkdirSync(OUT, { recursive: true })
  const rows: string[] = []
  for (const [name, route] of targets) {
    const runs: Lhr[] = []
    for (let run = 1; run <= RUNS; run++) {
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
          `--output-path=${OUT}/${name}-${run}`, '--quiet'], { stdio: 'inherit', shell: process.platform === 'win32', timeout: 180_000 })
      } finally {
        browser.kill()
        await exited
      }
      const lhr = JSON.parse(fs.readFileSync(`${OUT}/${name}-${run}.report.json`, 'utf8')) as Lhr
      // Medir a tela de login (ou a lista no lugar da galeria, sem ?servico=) não vale: precisa ser a página pedida.
      expect(lhr.finalDisplayedUrl, `${name} caiu fora da página medida`).toBe(`${baseURL}${route}`)
      runs.push(lhr)
    }
    // Mediana pela nota de performance (uma rodada isolada varia vários pontos); vira o relatório principal.
    const perf = (lhr: Lhr) => lhr.categories.performance.score ?? 0
    const order = runs.map((lhr, i) => ({ lhr, i })).sort((a, b) => perf(a.lhr) - perf(b.lhr))
    const median = order[Math.floor(order.length / 2)] as { lhr: Lhr; i: number }
    for (const ext of ['json', 'html']) {
      fs.copyFileSync(`${OUT}/${name}-${median.i + 1}.report.${ext}`, `${OUT}/${name}.report.${ext}`)
    }
    const lhr = median.lhr
    const score = (v: number | null) => (v === null ? '—' : String(Math.round(v * 100)))
    const lcp = (l: Lhr) => l.audits['largest-contentful-paint']?.numericValue
    const seconds = (l: Lhr) => {
      const v = lcp(l)
      return v === undefined ? '—' : `${(v / 1000).toFixed(2)} s`
    }
    // Mediana do próprio LCP: a rodada de nota mediana pode não ser a de LCP mediano.
    const byLcp = [...runs].sort((a, b) => (lcp(a) ?? Infinity) - (lcp(b) ?? Infinity))[Math.floor(runs.length / 2)] as Lhr
    const requests = lhr.audits['network-requests']?.details?.items ?? []
    const kb = (match: RegExp) => Math.round(requests.filter((r) => match.test(r.url))
      .reduce((sum, r) => sum + (r.transferSize ?? 0), 0) / 1024)
    // Captura final do Lighthouse, para comparar o visual antes/depois nos PRs de desempenho.
    const shot = lhr.audits['final-screenshot']?.details?.data
    if (shot) fs.writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(shot.split(',')[1] as string, 'base64'))
    rows.push(`| ${name} | ${score(lhr.categories.performance.score)} (${runs.map((r) => score(r.categories.performance.score)).join(' / ')}) | ${
      score(lhr.categories.accessibility.score)} | ${seconds(byLcp)} (${runs.map(seconds).join(' / ')}) | ${
      kb(/\.(woff2?|ttf|otf)(\?|$)/)} KB | ${kb(/./)} KB |`)
  }
  return ['| Página | Performance (mediana; 3 rodadas) | Acessibilidade | LCP (mediana; 3 rodadas) | Fontes | Transferido |',
    '|---|---|---|---|---|---|', ...rows].join('\n')
}

/** Acrescenta uma seção ao resumo.md (e ao resumo do job no CI). */
export function report(title: string, body: string) {
  fs.mkdirSync(OUT, { recursive: true })
  fs.appendFileSync(`${OUT}/resumo.md`, `### ${title}\n\n${body}\n\n`)
  console.log(`${title}\n${body}`)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n${body}\n\n`)
}
