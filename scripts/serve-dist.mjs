// DEPLOY-01: servidor estático só para o E2E de cabeçalhos. Serve dist/ aplicando dist/_headers do jeito do
// Cloudflare (regras somadas na ordem, "*" como curinga, "! Nome" desfaz) e devolve index.html para rota da SPA
// sem arquivo (not_found_handling = single-page-application). Uso: node scripts/serve-dist.mjs <porta>
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const root = path.resolve('dist')
const port = Number(process.argv[2] ?? 4173)
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json' }

/** Lê o _headers: lista de { padrão, ações } na ordem do arquivo. */
function parseHeaders(text) {
  const rules = []
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue
    if (!/^\s/.test(raw)) {
      const pattern = new RegExp(`^${raw.trim().split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`)
      rules.push({ pattern, actions: [] })
      continue
    }
    const line = raw.trim()
    const rule = rules.at(-1)
    if (line.startsWith('!')) rule.actions.push({ remove: line.slice(1).trim().toLowerCase() })
    else {
      const i = line.indexOf(':')
      rule.actions.push({ name: line.slice(0, i).trim().toLowerCase(), value: line.slice(i + 1).trim() })
    }
  }
  return rules
}

const rules = parseHeaders(fs.readFileSync(path.join(root, '_headers'), 'utf8'))
function headersFor(pathname) {
  const out = new Map()
  for (const rule of rules) {
    if (!rule.pattern.test(pathname)) continue
    for (const a of rule.actions) {
      if (a.remove) out.delete(a.remove)
      else out.set(a.name, out.has(a.name) ? `${out.get(a.name)}, ${a.value}` : a.value)
    }
  }
  return out
}

http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
  let file = path.join(root, pathname)
  let served = pathname
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory() || pathname === '/_headers') {
    file = path.join(root, 'index.html')
    served = '/index.html'
  }
  // Rota da SPA recebe os cabeçalhos do caminho pedido (como no Cloudflare), não os de /index.html.
  const headers = headersFor(served === '/index.html' && pathname !== '/' ? pathname : served)
  for (const [name, value] of headers) res.setHeader(name, value)
  res.setHeader('content-type', types[path.extname(file)] ?? 'application/octet-stream')
  fs.createReadStream(file).pipe(res)
}).listen(port, () => console.log(`dist/ com _headers em http://localhost:${port}`))
