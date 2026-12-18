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
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    build: {
      manifest: true,
      // A entrada sempre carrega estes módulos pequenos: juntos, comprimem melhor e cabem no limite do portal (bundle-budget.json).
      rolldownOptions: { output: { codeSplitting: { groups: [
        { name: 'base', test: /src[\\/](app[\\/]pwa|shared[\\/]lib[\\/]unsavedEdits|features[\\/]offline[\\/](lazy|rawDb))\.ts$/ },
      ] } } },
    },
    server: { port: 5173, strictPort: true },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.spec.ts', 'supabase/functions/rdo-pdf/rdo-pdf_test.ts', 'supabase/functions/report-pdf/report-pdf_test.ts'],
    },
  }
})
