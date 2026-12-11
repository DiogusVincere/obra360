// DEPLOY-01: servidor estático só para o E2E de cabeçalhos. Serve dist/ como o Cloudflare com o wrangler.jsonc do
// projeto: aplica dist/_headers (regras somadas na ordem, "*" como curinga, "! Nome" desfaz), reescreve as rotas de
// dist/_redirects (200) e devolve o dist/404.html com status 404 para o resto (not_found_handling = "404-page").
// No 404 aplica as regras do _headers pela URL pedida, sem o cache de asset: [HIPÓTESE] do comportamento do Cloudflare,
// conferida com curl no 1º deploy (docs/implantacao/roteiro.md). Escuta só em 127.0.0.1.
// Uso: node scripts/serve-dist.mjs <porta>
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const root = fs.realpathSync(path.resolve('dist'))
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

/** Arquivo dentro de dist/ (depois de resolver links simbólicos), ou null. Sem startsWith: "dist-x" não passa. */
function inside(file) {
  let real
  try { real = fs.realpathSync(file) } catch { return null }
  const rel = path.relative(root, real)
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null
  return fs.statSync(real).isFile() ? real : null
}

function notFound(res, pathname) {
  res.statusCode = 404
  for (const [name, value] of headersFor(pathname)) res.setHeader(name, value)
  // Cache de asset nunca vai no 404: um chunk ausente não pode ficar guardado como "não existe" por 1 ano.
  res.setHeader('cache-control', 'no-store')
  const page = inside(path.join(root, '404.html'))
  res.setHeader('content-type', page ? types['.html'] : 'text/plain; charset=utf-8')
  if (page) fs.createReadStream(page).pipe(res)
  else res.end('Não encontrado')
}

http.createServer((req, res) => {
  let pathname
  try { pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname) } catch { return notFound(res, '/') }
  const target = rewrite(pathname) ?? pathname
  const hidden = ['/_headers', '/_redirects'].includes(pathname)
  const file = hidden ? null : inside(path.join(root, target === '/' ? 'index.html' : target))
  if (!file) return notFound(res, pathname)
  // Os cabeçalhos casam com o caminho pedido (como no Cloudflare).
  for (const [name, value] of headersFor(pathname)) res.setHeader(name, value)
  res.setHeader('content-type', types[path.extname(file)] ?? 'application/octet-stream')
  fs.createReadStream(file).pipe(res)
}).listen(port, '127.0.0.1', () => console.log(`dist/ com _headers e _redirects em http://127.0.0.1:${port}`))
