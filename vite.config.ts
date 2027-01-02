import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { headersInRevision, securityHeaders } from './scripts/security-headers'

const THEME = '#1b4332'

export default defineConfig(({ mode }) => {
  // Mesmo fallback de src/shared/config: o nome do produto nunca é fixo no manifest.
  const appName = loadEnv(mode, process.cwd(), 'VITE_').VITE_APP_NAME || process.env.VITE_APP_NAME || 'Obra360'
  return {
    plugins: [
      // Só <script setup> no projeto (regra de lint): sem o suporte à Options API, o portal fica 1,6 KB menor.
      vue({ features: { optionsAPI: false } }),
      // securityHeaders: dist/_headers com a CSP apontando para a origem de VITE_SUPABASE_URL (DEPLOY-01, ADR-0007).
      securityHeaders(),
      // ADR-0016: só precache do código; sem runtimeCaching (API e URLs assinadas nunca entram no cache).
      VitePWA({
        strategies: 'generateSW',
        registerType: 'prompt',
        injectRegister: false,
        devOptions: { enabled: false },
        manifest: {
          name: appName,
          short_name: appName,
          lang: 'pt-BR',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          theme_color: THEME,
          background_color: THEME,
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          manifestTransforms: [(entries) => ({
            manifest: headersInRevision(entries, readFileSync(new URL('./public/_headers', import.meta.url), 'utf8')), warnings: [],
          })],
          // Inclui o portal, que não funciona offline: sem os chunks dele aqui, ele quebra depois de um deploy (ADR-0016).
          navigateFallback: 'index.html',
          // /convite/:token vai sempre à rede: o token do convite não passa pelo fallback do service worker.
          navigateFallbackDenylist: [/^\/auth\/callback/, /^\/convite\//, /^\/storage\//, /^\/functions\//, /^\/rest\//, /^\/auth\/v1\//],
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    resolve: { alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // O app não usa o Realtime, e o supabase-js o inclui sempre: sem ele, cada tela baixa 16 KB a menos (gzip).
      '@supabase/realtime-js': fileURLToPath(new URL('./src/services/realtimeStub.ts', import.meta.url)),
    } },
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
              // sinal NO_ABORT do #44, minúsculo e usado por várias APIs (sozinho, virava um arquivo a mais). unsavedEdits e pwa.ts (#39) e
              // callbackFailure já vão na entrada; no grupo deixam de ser arquivos próprios (ensaio: entrada 13 → 11). pinnedUser
              // também (já vai no index via supabase): com o readOnlyMode (#52) no núcleo, separado formava ciclo entre chunks.
              // errors.ts: o portal também o usa (loadError.ts); no grupo offline, levaria o Dexie para o portal.
              { name: 'nucleo', priority: 2,
                test: /src[\\/]features[\\/]offline[\\/](rawDb|lazy|cleanupBarrier|sessionCache|readOnlyMode|errors)\.ts|src[\\/]shared[\\/]lib[\\/](abort|unsavedEdits)\.ts|src[\\/]app[\\/]pwa\.ts|src[\\/]features[\\/]auth[\\/]callbackFailure\.ts|src[\\/]services[\\/]pinnedUser\.ts|vite\/preload-helper|plugin-vue:export-helper/ },
              // Fila offline + Dexie: só as telas da equipe baixam (o portal não importa nada daqui; o bundle-budget confere).
              // Inclui as APIs das telas de campo: os handlers da fila (features/*/offline.ts) já as importam, então vêm junto
              // com este chunk em toda tela da equipe. Separadas, eram arquivos a mais na 2ª leva (ensaio #31: 17 > 16).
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
      // Passa o supabase-js pelos mesmos aliases do build: os testes rodam com o Realtime substituído, como o app.
      server: { deps: { inline: [/@supabase[\\/]supabase-js/] } },
      include: ['src/**/*.spec.ts', 'supabase/functions/rdo-pdf/rdo-pdf_test.ts', 'supabase/functions/rdo-pdf/rdo-pdf-handler_test.ts', 'supabase/functions/report-pdf/report-pdf_test.ts', 'supabase/functions/report-pdf/refusal_test.ts', 'supabase/functions/project-pdf/checks_test.ts', 'supabase/functions/email-dispatch/email-dispatch_test.ts', 'supabase/functions/data-export/limits_test.ts', 'supabase/functions/_shared/server-key_test.ts', 'supabase/functions/_shared/errors_test.ts', 'supabase/functions/_shared/image_test.ts', 'supabase/functions/project-photo/project-photo_test.ts', 'supabase/functions/_shared/pdf-renderer_test.ts', 'scripts/deploy-checks.spec.mjs'],
      // As funções importam `npm:` (Deno); no teste, o pacote instalado (simulado com vi.mock) ou um substituto.
      alias: {
        'npm:@supabase/supabase-js@2.120.1': '@supabase/supabase-js',
        'npm:nodemailer@6': fileURLToPath(new URL('./supabase/functions/email-dispatch/nodemailer-stub_test.ts', import.meta.url)),
      },
    },
  }
})
