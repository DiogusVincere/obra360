// E2E contra o build de produção (vite build + vite preview): o que só existe no build, como a ordem dos scripts
// no <head> e os chunks em /assets. Mesma stack local do E2E: o import abaixo resolve URL e chaves.
import { defineConfig } from '@playwright/test'
import base from './playwright.config'

const port = Number(process.env.E2E_BUILD_PORT ?? 5185)
// webServer da base pode ser um objeto ou uma lista: pega o que tem as variáveis do Supabase.
const env = [base.webServer ?? []].flat().map((s) => (s as { env?: Record<string, string> }).env)
  .find((e) => e?.VITE_SUPABASE_URL)
if (!env) throw new Error('VITE_SUPABASE_URL não encontrada no webServer de playwright.config.ts.')

export default defineConfig({
  ...base,
  testDir: 'e2e/build',
  testIgnore: undefined,
  // Sem service worker: com ele, a tela que "não baixa" viria do precache (isso é dos specs pwa-*).
  use: { ...base.use, baseURL: `http://localhost:${port}`, serviceWorkers: 'block' },
  webServer: {
    command: `npx vite build && npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 240_000,
    env,
  },
})
