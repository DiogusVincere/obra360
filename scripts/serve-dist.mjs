// DEPLOY-01: servidor estático só para o E2E de cabeçalhos. Serve dist/ como o Cloudflare com o wrangler.jsonc do
// projeto: aplica dist/_headers (regras somadas na ordem, "*" como curinga, "! Nome" desfaz), reescreve as rotas de
// dist/_redirects (200) e devolve 404 para o resto (not_found_handling = none). Uso: node scripts/serve-dist.mjs <porta>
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

// _redirects: "origem destino 200" (só reescrita; "/*" no fim casa o prefixo).
const rewrites = fs.readFileSync(path.join(root, '_redirects'), 'utf8').split(/\r?\n/)
  .map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/\s+/))
function rewrite(pathname) {
  const hit = rewrites.find(([from]) => (from.endsWith('/*') ? pathname.startsWith(from.slice(0, -1)) : pathname === from))
  return hit ? hit[1] : null
}

http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
  const target = rewrite(pathname) ?? pathname
  let file = path.join(root, target === '/' ? 'index.html' : target)
  const hidden = ['/_headers', '/_redirects'].includes(pathname)
  if (hidden || !file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.statusCode = 404
    res.setHeader('content-type', 'text/plain; charset=utf-8')
    res.end('Não encontrado')
    return
  }
  // Os cabeçalhos casam com o caminho pedido (como no Cloudflare).
  for (const [name, value] of headersFor(pathname)) res.setHeader(name, value)
  res.setHeader('content-type', types[path.extname(file)] ?? 'application/octet-stream')
  fs.createReadStream(file).pipe(res)
}).listen(port, () => console.log(`dist/ com _headers e _redirects em http://localhost:${port}`))
