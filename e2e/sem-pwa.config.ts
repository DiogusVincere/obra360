// Build como o de antes do PWA (sem service worker, sem registro e sem manifest), para testar a volta de versão (A14).
import type { PluginOption, UserConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'
import base from '../vite.config'

const isPwa = (plugin: PluginOption) => !!plugin && 'name' in plugin && plugin.name.startsWith('vite-plugin-pwa')

export default defineConfig((env) => {
  const config = base(env) as UserConfig
  // Desligado, e não só removido: src/app/pwa.ts importa o módulo virtual do plugin, que assim vira uma função vazia.
  const plugins = (config.plugins ?? []).flat().filter((plugin) => !isPwa(plugin as PluginOption))
  return { ...config, plugins: [...plugins, VitePWA({ disable: true })] }
})
