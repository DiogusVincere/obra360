import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { securityHeaders } from './scripts/security-headers'

export default defineConfig({
  // securityHeaders: dist/_headers com a CSP apontando para a origem de VITE_SUPABASE_URL (DEPLOY-01, ADR-0007).
  plugins: [vue(), securityHeaders()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    manifest: true,
    rolldownOptions: {
      output: {
        // PERF-04: no 4G lento cada arquivo custa uma volta de rede (~0,56 s no teste), e o HTTP/1.1 abre só 6 de cada
        // vez. Junta os módulos pequenos que sempre chegam juntos: menos arquivos nas duas levas até o botão Foto.
        codeSplitting: {
          // Só os módulos do teste entram no grupo: as dependências seguem a divisão normal (senão o grupo offline
          // arrastava Vue e Supabase e ia parar na entrada, com o Dexie no portal).
          includeDependenciesRecursively: false,
          groups: [
            // Núcleo de boot (já vai no index): o que main.ts importa da fila offline sem o Dexie, e os helpers. abort.ts é o
            // sinal NO_ABORT do #44, minúsculo e usado por várias APIs (sozinho, virava um arquivo a mais). unsavedEdits (#39) e
            // callbackFailure já vão na entrada; no grupo deixam de ser arquivos próprios (ensaio: entrada 13 → 11). pinnedUser
            // também (já vai no index via supabase): com o readOnlyMode (#52) no núcleo, separado formava ciclo entre chunks.
            { name: 'nucleo', priority: 2,
              test: /src[\\/]features[\\/]offline[\\/](rawDb|lazy|cleanupBarrier|sessionCache|readOnlyMode)\.ts|src[\\/]shared[\\/]lib[\\/](abort|unsavedEdits)\.ts|src[\\/]features[\\/]auth[\\/]callbackFailure\.ts|src[\\/]services[\\/]pinnedUser\.ts|vite\/preload-helper|plugin-vue:export-helper/ },
            // Fila offline + Dexie: só as telas da equipe baixam (o portal não importa nada daqui; o bundle-budget confere).
            // Inclui as APIs das telas de campo: os handlers da fila (features/*/offline.ts) já as importam, então vêm junto
            // com este chunk em toda tela da equipe. Separadas, eram arquivos a mais na 2ª leva (ensaio #31: 17 > 16).
            // Sem ponto no nome: o script de um .vue chega como "X.vue?…lang.ts" e levaria a faixa do App (e o Dexie) ao portal.
            { name: 'offline', priority: 1,
              test: /src[\\/]features[\\/]offline[\\/][^\\/.]+\.ts|src[\\/]features[\\/][^\\/]+[\\/]offline\.ts|src[\\/]shared[\\/]lib[\\/]uuid\.ts|src[\\/]features[\\/](wbs|photos|daily-reports)[\\/](api|pending)\.ts|node_modules[\\/](dexie|uuid)[\\/]/ },
          ],
        },
      },
    },
  },
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.spec.ts', 'supabase/functions/rdo-pdf/rdo-pdf_test.ts', 'supabase/functions/report-pdf/report-pdf_test.ts', 'supabase/functions/email-dispatch/email-dispatch_test.ts', 'supabase/functions/_shared/server-key_test.ts'],
    // As funções importam `npm:` (Deno); no teste, o pacote instalado (simulado com vi.mock) ou um substituto.
    alias: {
      'npm:@supabase/supabase-js@2': '@supabase/supabase-js',
      'npm:nodemailer@6': fileURLToPath(new URL('./supabase/functions/email-dispatch/nodemailer-stub_test.ts', import.meta.url)),
    },
  },
})
