// DEPLOY-01: E2E dos cabeçalhos de segurança (CSP etc.) contra o build de produção servido com dist/_headers,
// do jeito do Cloudflare (scripts/serve-dist.mjs). Mesma stack local do E2E: o import abaixo resolve URL e chaves.
import { defineConfig } from '@playwright/test'
import base, { pdfFakeServer } from './playwright.config'

const port = Number(process.env.E2E_PORT ?? 5183)
// webServer da base pode ser um objeto ou uma lista (o PWA do #39 acrescenta o preview). Sem estas variáveis o build
// sai sem VITE_SUPABASE_URL e o app para em "Carregando…"; por isso falha aqui, cedo e com mensagem clara.
const servers = [base.webServer ?? []].flat() as { env?: Record<string, string> }[]
const env = servers.find((s) => s.env?.VITE_SUPABASE_URL)?.env
if (!env) throw new Error('VITE_SUPABASE_URL não encontrada no webServer de playwright.config.ts.')

export default defineConfig({
  ...base,
  testDir: 'e2e/headers',
  testIgnore: undefined,
  webServer: [{
    command: `npx vite build && node scripts/serve-dist.mjs ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 240_000,
    env,
  }, pdfFakeServer],
})
