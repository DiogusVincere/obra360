// PERF-01/04: Lighthouse mobile no Portal do Cliente e no modo campo, já logados, contra o build de produção servido por `vite preview`.
// Mesma stack local do E2E (o import abaixo resolve URL e chaves). Só reporta: as notas não falham o CI.
import { defineConfig } from '@playwright/test'
import base from './playwright.config'

const port = Number(process.env.E2E_PORT ?? 5183)
// webServer da base pode ser um objeto ou uma lista (o PWA do #39 acrescenta o preview). Sem estas variáveis o build
// sai sem VITE_SUPABASE_URL e o app para em "Carregando…"; por isso falha aqui, cedo e com mensagem clara.
const servers = [base.webServer ?? []].flat() as { env?: Record<string, string> }[]
const env = servers.find((s) => s.env?.VITE_SUPABASE_URL)?.env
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
