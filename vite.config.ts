import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { securityHeaders } from './scripts/security-headers'

export default defineConfig({
  // securityHeaders: dist/_headers com a CSP apontando para a origem de VITE_SUPABASE_URL (DEPLOY-01, ADR-0007).
  plugins: [vue(), securityHeaders()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { manifest: true },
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
