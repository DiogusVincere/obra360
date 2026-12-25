// E2E (plano de testes §4): Chromium em celular emulado contra a stack local do Supabase.
// Pré-requisito: `npm run db:start` (a URL e as chaves locais vêm de `supabase status`).
import { execSync } from 'node:child_process'
import { defineConfig, devices } from '@playwright/test'

function localStack(): Record<string, string> {
  if (process.env.E2E_SUPABASE_URL && process.env.E2E_ANON_KEY && process.env.E2E_SERVICE_ROLE_KEY) {
    return { API_URL: process.env.E2E_SUPABASE_URL, ANON_KEY: process.env.E2E_ANON_KEY,
      SERVICE_ROLE_KEY: process.env.E2E_SERVICE_ROLE_KEY }
  }
  const out = execSync('npx supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  return Object.fromEntries(out.split(/\r?\n/).map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/))
    .filter((m): m is RegExpMatchArray => !!m).map((m) => [m[1] as string, m[2] as string]))
}

const stack = localStack()
// A chave de serviço só pode vir de uma stack local: nunca rodar estes testes contra projeto remoto.
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(stack.API_URL ?? '')) {
  throw new Error(`E2E só roda contra o Supabase local; recebido: ${stack.API_URL ?? '(vazio)'}`)
}
process.env.E2E_SUPABASE_URL = stack.API_URL
process.env.E2E_ANON_KEY = stack.ANON_KEY
process.env.E2E_SERVICE_ROLE_KEY = stack.SERVICE_ROLE_KEY
const port = Number(process.env.E2E_PORT ?? 5183)
// PWA-01: o service worker só existe no build; os specs pwa-*.spec.ts usam este servidor (vite preview).
const pwaPort = Number(process.env.E2E_PWA_PORT ?? 5184)
// Renderizador de PDF falso (e2e/pdf-fake.mjs): as funções rdo-pdf e report-pdf o usam só na pilha local, com
// CLOUDFLARE_PDF_API_BASE no supabase/functions/.env (job e2e do CI).
export const pdfFakePort = Number(process.env.E2E_PDF_FAKE_PORT ?? 5189)
export const pdfFakeServer = {
  command: `node e2e/pdf-fake.mjs ${pdfFakePort}`,
  url: `http://127.0.0.1:${pdfFakePort}/__saude`,
  reuseExistingServer: false,
}
const viteEnv = { VITE_SUPABASE_URL: stack.API_URL ?? '', VITE_SUPABASE_ANON_KEY: stack.ANON_KEY ?? '', VITE_APP_NAME: 'Obra360',
  // Canal do titular (US-33): endereço reservado para exemplos (RFC 2606), DEMONSTRATIVO.
  VITE_PRIVACY_CONTACT_EMAIL: 'lgpd@example.com' }

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  // Rodam à parte, contra o build: Lighthouse (PERF-01, playwright.lighthouse.config.ts), falha na abertura
  // (playwright.build.config.ts) e cabeçalhos de segurança (DEPLOY-01, playwright.headers.config.ts).
  testIgnore: ['**/perf/**', '**/build/**', '**/headers/**'],
  fullyParallel: false,
  workers: 1,
  // Sem nova tentativa: o CI aquece as Edge Functions antes; teste instável deve falhar, não ser mascarado.
  retries: 0,
  reporter: [['list']],
  use: { ...devices['Pixel 7'], baseURL: `http://localhost:${port}`, trace: 'retain-on-failure' },
  webServer: [
    {
      command: `npx vite --port ${port} --strictPort`,
      url: `http://localhost:${port}`,
      reuseExistingServer: false,
      env: viteEnv,
    },
    {
      command: `npx vite build && npx vite preview --port ${pwaPort} --strictPort`,
      url: `http://localhost:${pwaPort}`,
      reuseExistingServer: false,
      timeout: 240_000,
      env: viteEnv,
    },
    pdfFakeServer,
  ],
})
