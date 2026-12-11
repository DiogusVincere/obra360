// DEPLOY-01: E2E dos cabeçalhos de segurança (CSP etc.) contra o build de produção servido com dist/_headers,
// do jeito do Cloudflare (scripts/serve-dist.mjs). Mesma stack local do E2E: o import abaixo resolve URL e chaves.
import { defineConfig } from '@playwright/test'
import base from './playwright.config'

const port = Number(process.env.E2E_PORT ?? 5183)
const server = base.webServer as { env?: Record<string, string> }

export default defineConfig({
  ...base,
  testDir: 'e2e/headers',
  testIgnore: undefined,
  webServer: {
    command: `npx vite build && node scripts/serve-dist.mjs ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: server.env,
  },
})
