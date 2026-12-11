// DEPLOY-01 (ADR-0007): gera dist/_headers a partir do modelo public/_headers, com a origem do Supabase vinda de
// VITE_SUPABASE_URL no build (nada fixo no código), e confere os limites do Cloudflare.
import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

const PLACEHOLDER = '{{SUPABASE_ORIGIN}}'

/** Troca a origem do Supabase no modelo e valida o resultado. */
export function renderHeaders(template: string, supabaseUrl: string | undefined): string {
  let origin: string
  try {
    origin = new URL(supabaseUrl ?? '').origin
  } catch {
    throw new Error(`_headers: VITE_SUPABASE_URL inválida ou ausente (${supabaseUrl || 'vazia'}).`)
  }
  const out = template.split(PLACEHOLDER).join(origin)
  const lines = out.split(/\r?\n/)
  const rules = lines.filter((line) => line.startsWith('/')).length
  const long = lines.find((line) => line.length > 2000)
  if (rules > 100) throw new Error(`_headers: ${rules} regras (limite do Cloudflare: 100).`)
  if (long) throw new Error(`_headers: linha com ${long.length} caracteres (limite do Cloudflare: 2.000).`)
  if (out.includes('{{')) throw new Error('_headers: marcador sem valor no modelo.')
  return out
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
    writeBundle() {
      const file = path.join(outDir, '_headers')
      fs.writeFileSync(file, renderHeaders(fs.readFileSync(file, 'utf8'), supabaseUrl))
    },
  }
}
