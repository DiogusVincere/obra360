// DEPLOY-01 (ADR-0007): gera dist/_headers a partir do modelo public/_headers, com a origem do Supabase vinda de
// VITE_SUPABASE_URL no build (nada fixo no código), e confere os limites do Cloudflare.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

const PLACEHOLDER = '{{SUPABASE_ORIGIN}}'
/** Atributo style="" em HTML (estático do Vue no JS, ou páginas .html): sem 'unsafe-inline', a CSP bloqueia. */
const INLINE_STYLE = /<[a-z][^<>]*\sstyle=["'\\]/i

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']

/**
 * Origem do Supabase para a CSP: só http(s), sem curinga nem origem "null"; fora de máquina local, só https
 * (deploy). Lança erro com mensagem clara, que interrompe o build.
 */
export function supabaseOrigin(supabaseUrl: string | undefined): string {
  let url: URL
  try {
    url = new URL(supabaseUrl ?? '')
  } catch {
    throw new Error(`_headers: VITE_SUPABASE_URL inválida ou ausente (${supabaseUrl || 'vazia'}).`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`_headers: VITE_SUPABASE_URL precisa ser http(s) (veio ${url.protocol}).`)
  }
  if (url.origin === 'null' || url.hostname.includes('*') || (supabaseUrl ?? '').includes('*')) {
    throw new Error('_headers: VITE_SUPABASE_URL sem curinga e com origem válida.')
  }
  if (url.protocol === 'http:' && !LOCAL_HOSTS.includes(url.hostname)) {
    throw new Error(`_headers: VITE_SUPABASE_URL precisa ser https fora da máquina local (${url.origin}).`)
  }
  return url.origin
}

/** Troca a origem do Supabase no modelo e valida o resultado. */
export function renderHeaders(template: string, supabaseUrl: string | undefined): string {
  const origin = supabaseOrigin(supabaseUrl)
  const out = template.split(PLACEHOLDER).join(origin)
  const lines = out.split(/\r?\n/)
  const rules = lines.filter((line) => line.startsWith('/')).length
  const long = lines.find((line) => line.length > 2000)
  if (rules > 100) throw new Error(`_headers: ${rules} regras (limite do Cloudflare: 100).`)
  if (long) throw new Error(`_headers: linha com ${long.length} caracteres (limite do Cloudflare: 2.000).`)
  if (out.includes('{{')) throw new Error('_headers: marcador sem valor no modelo.')
  return out
}

/**
 * Precache (ADR-0016): a cópia guardada do index.html leva junto os cabeçalhos da resposta, inclusive a CSP. Com o hash do
 * _headers na revisão, um deploy que muda só os cabeçalhos também gera versão nova.
 */
export function headersInRevision<T extends { url: string; revision: string | null }>(entries: T[], template: string): T[] {
  const hash = createHash('sha256').update(template).digest('hex').slice(0, 16)
  if (!entries.some((e) => e.url === 'index.html')) throw new Error('precache sem index.html: a CSP ficaria presa no cache.')
  return entries.map((e) => e.url === 'index.html' ? { ...e, revision: `${e.revision ?? ''}-${hash}` } : e)
}

/** Plugin do Vite: só no build, reescreve o _headers copiado de public/ para o diretório de saída. */
export function securityHeaders(): Plugin {
  let supabaseUrl: string | undefined
  let outDir = 'dist'
  return {
    name: 'obra360-security-headers',
    apply: 'build',
    configResolved(config) {
      supabaseUrl = config.env.VITE_SUPABASE_URL as string | undefined
      outDir = path.resolve(config.root, config.build.outDir)
    },
    // Sem 'unsafe-inline' na CSP, style="" só funciona aplicado pelo Vue via CSSOM. Bloco estático grande o
    // bastante vira HTML pronto (innerHTML) no build e aí o navegador bloqueia o estilo: o build falha antes.
    generateBundle(_options, bundle) {
      const offenders = Object.values(bundle)
        .filter((c) => c.type === 'chunk' && INLINE_STYLE.test(c.code)).map((c) => c.fileName)
      if (offenders.length) {
        this.error(`HTML estático com style="" (a CSP bloqueia): ${offenders.join(', ')}. Use uma classe no CSS.`)
      }
    },
    writeBundle() {
      // index.html só fica pronto depois do generateBundle: confere o arquivo gravado.
      const html = fs.readdirSync(outDir).filter((f) => f.endsWith('.html'))
        .filter((f) => INLINE_STYLE.test(fs.readFileSync(path.join(outDir, f), 'utf8')))
      if (html.length) {
        throw new Error(`HTML com style="" (a CSP bloqueia): ${html.join(', ')}. Use uma classe no CSS.`)
      }
      const file = path.join(outDir, '_headers')
      fs.writeFileSync(file, renderHeaders(fs.readFileSync(file, 'utf8'), supabaseUrl))
    },
  }
}
