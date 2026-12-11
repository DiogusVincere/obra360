// PERF-01/04: orçamento do JavaScript que o celular baixa ao abrir o portal do cliente e as telas do modo campo
// (rede fraca). Soma, em gzip, o fechamento de imports estáticos da entrada + rota, lido do manifest do build.
// Entradas do modo campo ("campo": true) incluem o que o roteador carrega antes de abrir a tela da equipe (fila
// offline e fontes) e não passam pelas checagens do portal.
// Uso: `npm run build && node scripts/bundle-budget.mjs`. Falha se passar do limite de bundle-budget.json.
import fs from 'node:fs'
import zlib from 'node:zlib'

const manifest = JSON.parse(fs.readFileSync('dist/.vite/manifest.json', 'utf8'))
const budget = JSON.parse(fs.readFileSync('bundle-budget.json', 'utf8'))
const gzip = (file) => zlib.gzipSync(fs.readFileSync(`dist/${file}`), { level: 9 }).length

function closure(keys) {
  const seen = new Set()
  const stack = [...keys]
  while (stack.length) {
    const key = stack.pop()
    if (seen.has(key)) continue
    if (!manifest[key]) throw new Error(`Chunk ausente no manifest: ${key}`)
    seen.add(key)
    stack.push(...(manifest[key].imports ?? []))
  }
  return [...seen]
}

const entry = Object.keys(manifest).find((key) => manifest[key].isEntry)
const internal = /src\/(app\/(OrgHome|Home)View|features\/(projects|wbs|daily-reports|quality|photos|organizations|clients|platform|technical-responsibility)\/)/
let failed = false
const lines = []
for (const [name, { routes, maxGzipKB, campo = false }] of Object.entries(budget)) {
  const chunks = closure([entry, ...routes])
  const leaked = campo ? [] : chunks.filter((key) => internal.test(key))
  // PERF-02a: a fila offline da equipe (Dexie) não pode voltar para o portal.
  const dexie = campo ? [] : chunks.filter((key) => fs.readFileSync(`dist/${manifest[key].file}`, 'utf8').includes('Dexie'))
  const kb = chunks.reduce((sum, key) => sum + gzip(manifest[key].file) + (manifest[key].css ?? []).reduce((s, c) => s + gzip(c), 0), 0) / 1024
  const ok = kb <= maxGzipKB && leaked.length === 0 && dexie.length === 0
  failed ||= !ok
  lines.push(`| ${name} | ${kb.toFixed(1)} KB | ${maxGzipKB} KB | ${chunks.length} | ${ok ? 'ok' : 'ESTOUROU'} |`)
  if (leaked.length) lines.push(`|  ↳ telas internas no portal: ${leaked.join(', ')} | | | | |`)
  if (dexie.length) lines.push(`|  ↳ Dexie (fila offline) no portal: ${dexie.map((key) => manifest[key].file).join(', ')} | | | | |`)
}
const report = ['| Página | JS+CSS gzip | Limite | Chunks | Situação |', '|---|---|---|---|---|', ...lines].join('\n')
console.log(report)
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Orçamento de bundle (portal e modo campo)\n\n${report}\n`)
if (failed) {
  console.error('Orçamento de bundle estourado (limite = medido + 10%: portal em PERF-01/02, campo em PERF-04).')
  process.exit(1)
}
