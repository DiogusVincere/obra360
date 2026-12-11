import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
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
            // Núcleo de boot (já vai no index): o que main.ts importa da fila offline sem o Dexie, e os helpers.
            { name: 'nucleo', priority: 2,
              test: /src[\\/]features[\\/]offline[\\/](names|rawDb|lazy|cleanupBarrier|sessionCache)\.ts|vite\/preload-helper|plugin-vue:export-helper/ },
            // Fila offline + Dexie: só as telas da equipe baixam (o portal não importa nada daqui; o bundle-budget confere).
            { name: 'offline', priority: 1,
              test: /src[\\/]features[\\/]offline[\\/][^\\/]+\.ts|src[\\/]features[\\/][^\\/]+[\\/]offline\.ts|src[\\/]shared[\\/]lib[\\/]uuid\.ts|node_modules[\\/](dexie|uuid)[\\/]/ },
          ],
        },
      },
    },
  },
  server: { port: 5173, strictPort: true },
  test: { environment: 'jsdom', include: ['src/**/*.spec.ts'] },
})
