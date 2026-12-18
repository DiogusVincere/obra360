// PERF-01: Lighthouse mobile no Portal do Cliente já logado, contra o build de produção servido por `vite preview`.
// Mesma stack local do E2E (o import abaixo resolve URL e chaves). Só reporta: as notas não falham o CI.
import { defineConfig } from '@playwright/test'
import base from './playwright.config'

const port = Number(process.env.E2E_PORT ?? 5183)
// webServer da base pode ser um objeto ou uma lista: pega o que tem as variáveis do Supabase.
const env = [base.webServer ?? []].flat().map((s) => (s as { env?: Record<string, string> }).env)
  .find((e) => e?.VITE_SUPABASE_URL)
if (!env) throw new Error('VITE_SUPABASE_URL não encontrada no webServer de playwright.config.ts.')

export default defineConfig({
  ...base,
  testDir: 'e2e/perf',
  testIgnore: undefined,
  reporter: [['list']],
  webServer: {
    command: `npx vite build && npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 240_000,
    env,
  },
})
