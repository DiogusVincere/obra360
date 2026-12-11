// PERF-01/04: Lighthouse mobile no Portal do Cliente e no modo campo, já logados, contra o build de produção servido por `vite preview`.
// Mesma stack local do E2E (o import abaixo resolve URL e chaves). Só reporta: as notas não falham o CI.
import { defineConfig } from '@playwright/test'
import base from './playwright.config'

const port = Number(process.env.E2E_PORT ?? 5183)
const server = base.webServer as { env?: Record<string, string> }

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
    env: server.env,
  },
})
