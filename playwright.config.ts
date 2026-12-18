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
// DESCARTÁVEL: navegador da rodada. O Firefox não aceita isMobile; nele o celular é só o tamanho da tela e o toque.
const aparelhos = {
  firefox: { browserName: 'firefox' as const, viewport: devices['Pixel 7'].viewport, hasTouch: true },
  webkit: { ...devices['iPhone 15'], browserName: 'webkit' as const },
}
const aparelho = aparelhos[process.env.E2E_BROWSER as keyof typeof aparelhos]
if (!aparelho) throw new Error('Defina E2E_BROWSER como firefox ou webkit.')

export default defineConfig({
  testDir: 'e2e',
  // Rodam à parte, contra o build: Lighthouse (PERF-01, playwright.lighthouse.config.ts), falha na abertura
  // (playwright.build.config.ts) e cabeçalhos de segurança (DEPLOY-01, playwright.headers.config.ts).
  testIgnore: ['**/perf/**', '**/build/**', '**/headers/**'],
  fullyParallel: false,
  workers: 1,
  // Sem nova tentativa: o CI aquece as Edge Functions antes; teste instável deve falhar, não ser mascarado.
  retries: 1,
  reporter: [['list'], ['json']],
  use: { ...aparelho, baseURL: `http://localhost:${port}`, trace: 'retain-on-failure' },
  webServer: {
    command: `npx vite --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    env: { VITE_SUPABASE_URL: stack.API_URL ?? '', VITE_SUPABASE_ANON_KEY: stack.ANON_KEY ?? '', VITE_APP_NAME: 'Obra360' },
  },
})
