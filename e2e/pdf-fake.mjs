// Renderizador de PDF falso para o E2E, no lugar da Cloudflare (CLOUDFLARE_PDF_API_BASE, aceito só na pilha local:
// supabase/functions/_shared/pdf-renderer.ts). Confere o pedido e devolve um PDF mínimo; não renderiza nada.
// No CI escuta em 0.0.0.0: no Linux o edge runtime chega pelo host.docker.internal, e 127.0.0.1 recusaria o contêiner.
// Fora do CI, só 127.0.0.1, para não abrir a porta na rede local.
// Nunca registra o HTML recebido: guarda só, em memória, as conferências do último pedido de cada marcador.
// Uso: node e2e/pdf-fake.mjs <porta>
import http from 'node:http'

// Valor claramente falso; o mesmo do supabase/functions/.env do job e2e-partes (.github/workflows/ci.yml).
const FAKE_TOKEN = 'token-falso-e2e-sem-valor'
const PDF = Buffer.from('%PDF-1.4\n% renderizador falso do E2E (DEMONSTRATIVO)\n1 0 obj\n<< /Type /Catalog >>\nendobj\n'
  + 'trailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1')
const port = Number(process.argv[2] ?? 5189)
/** Próxima resposta para o pedido cujo HTML contém o marcador: 'erro' (HTTP 500) ou 'nao-pdf'. */
const next = new Map()
/** Conferências dos pedidos que continham cada marcador registrado em /__observar (imagens: as do último pedido). */
const seen = new Map()
const watched = new Set()

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

async function readBody(req, max = 16 * 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > max) throw new Error('corpo grande demais')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** O que o renderizador real não pode receber: JavaScript ligado, script no HTML ou recurso de fora. */
function problems(body) {
  const list = []
  if (body.setJavaScriptEnabled !== false) list.push('JavaScript não desligado')
  if (!Array.isArray(body.rejectRequestPattern) || !body.rejectRequestPattern.includes('^https?://')) {
    list.push('pedidos externos não bloqueados')
  }
  if (typeof body.html !== 'string' || !body.html.trim()) list.push('HTML vazio')
  else {
    if (/<script\b/i.test(body.html)) list.push('script no HTML')
    // Recurso que o navegador buscaria (imagem, folha de estilo, fonte); link clicável no PDF não é busca.
    const external = /\bsrc\s*=\s*["']?\s*(?:https?:)?\/\//i.test(body.html)
      || /<link\b[^>]*\bhref\s*=\s*["']?\s*(?:https?:)?\/\//i.test(body.html)
      || /url\(\s*["']?\s*(?:https?:)?\/\//i.test(body.html) || /@import\b/i.test(body.html)
    if (external) {
      list.push('recurso externo no HTML')
    }
  }
  if (!body.pdfOptions?.displayHeaderFooter || typeof body.pdfOptions?.footerTemplate !== 'string') list.push('sem rodapé')
  return list
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://renderizador-falso')
    if (req.method === 'GET' && url.pathname === '/__saude') return json(res, 200, { ok: true })
    if (req.method === 'POST' && url.pathname === '/__proximo') {
      const { contem, resposta } = JSON.parse(await readBody(req, 4096))
      if (typeof contem !== 'string' || !contem || !['erro', 'nao-pdf'].includes(resposta)) return json(res, 400, {})
      next.set(contem, resposta)
      return json(res, 200, { ok: true })
    }
    if (req.method === 'POST' && url.pathname === '/__observar') {
      const { contem } = JSON.parse(await readBody(req, 4096))
      if (typeof contem !== 'string' || !contem) return json(res, 400, {})
      watched.add(contem)
      seen.delete(contem)
      return json(res, 200, { ok: true })
    }
    if (req.method === 'GET' && url.pathname === '/__conferir') {
      return json(res, 200, seen.get(url.searchParams.get('contem') ?? '') ?? { pedidos: 0, problemas: [], imagens: 0 })
    }
    if (req.method !== 'POST' || !/^\/client\/v4\/accounts\/[a-z0-9]+\/browser-rendering\/pdf$/i.test(url.pathname)) {
      return json(res, 404, { success: false })
    }
    if (req.headers.authorization !== `Bearer ${FAKE_TOKEN}`) return json(res, 401, { success: false })
    const body = JSON.parse(await readBody(req))
    const found = problems(body)
    const html = typeof body.html === 'string' ? body.html : ''
    for (const marker of watched) {
      if (html.includes(marker)) {
        const before = seen.get(marker) ?? { pedidos: 0, problemas: [] }
        // Só a contagem de imagens embutidas (<img src="data:image/…">); o conteúdo nunca sai daqui.
        const imagens = (html.match(/<img\b[^>]*\bsrc\s*=\s*["']data:image\//gi) ?? []).length
        seen.set(marker, { pedidos: before.pedidos + 1, problemas: [...new Set([...before.problemas, ...found])], imagens })
      }
    }
    if (found.length) return json(res, 422, { success: false })
    const marker = [...next.keys()].find((m) => html.includes(m))
    const answer = marker ? next.get(marker) : null
    if (marker) next.delete(marker)
    if (answer === 'erro') return json(res, 500, { success: false })
    if (answer === 'nao-pdf') return json(res, 200, { success: false })
    res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': PDF.length })
    res.end(PDF)
  } catch {
    json(res, 400, { success: false })
  }
})
const host = process.env.CI ? '0.0.0.0' : '127.0.0.1'
server.listen(port, host, () => console.log(`renderizador falso de PDF em ${host}:${port}`))
