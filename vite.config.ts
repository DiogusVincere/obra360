import { fileURLToPath, URL } from 'node:url'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { securityHeaders } from './scripts/security-headers'

const THEME = '#1b4332'

export default defineConfig(({ mode }) => {
  // Mesmo fallback de src/shared/config: o nome do produto nunca é fixo no manifest.
  const appName = loadEnv(mode, process.cwd(), 'VITE_').VITE_APP_NAME || process.env.VITE_APP_NAME || 'Obra360'
  return {
    plugins: [
      vue(),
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
          // O portal do cliente não funciona offline (ADR-0016): os chunks dele ficam fora do precache, que fica menor.
          globIgnores: ['**/assets/Portal*'],
          navigateFallback: 'index.html',
          // /convite/:token vai sempre à rede: o token do convite não passa pelo fallback do service worker.
          navigateFallbackDenylist: [/^\/auth\/callback/, /^\/convite\//, /^\/storage\//, /^\/functions\//, /^\/rest\//, /^\/auth\/v1\//],
          cleanupOutdatedCaches: true,
        },
      }),
      // securityHeaders: dist/_headers com a CSP apontando para a origem de VITE_SUPABASE_URL (DEPLOY-01, ADR-0007).
      securityHeaders(),
    ],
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
              // Núcleo de boot (já vai no index): o que main.ts importa da fila offline sem o Dexie (inclui readOnlyMode, só Vue), e os helpers.
              // #38/#44: abort.ts (NO_ABORT), unsavedEdits (#39) e callbackFailure no núcleo; APIs de campo no grupo offline (PERF-04).
              { name: 'nucleo', priority: 2,
                test: /src[\\/]features[\\/]offline[\\/](names|rawDb|lazy|cleanupBarrier|sessionCache|readOnlyMode)\.ts|src[\\/]shared[\\/]lib[\\/](abort|unsavedEdits)\.ts|src[\\/]features[\\/]auth[\\/]callbackFailure\.ts|src[\\/]services[\\/]pinnedUser\.ts|src[\\/]features[\\/]offline[\\/]ReadOnlyBanner\.vue|vite\/preload-helper|plugin-vue:export-helper/ },
              // Fila offline + Dexie: só as telas da equipe baixam (o portal não importa nada daqui; o bundle-budget confere).
              { name: 'offline', priority: 1,
                test: /src[\\/]features[\\/]offline[\\/][^\\/]+\.ts|src[\\/]features[\\/][^\\/]+[\\/]offline\.ts|src[\\/]shared[\\/]lib[\\/]uuid\.ts|src[\\/]features[\\/](wbs|photos|daily-reports)[\\/](api|pending)\.ts|node_modules[\\/](dexie|uuid)[\\/]/ },
            ],
          },
        },
      },
    },
    server: { port: 5173, strictPort: true },
    test: { environment: 'jsdom', include: ['src/**/*.spec.ts', 'supabase/functions/rdo-pdf/rdo-pdf_test.ts'] },
  }
})
