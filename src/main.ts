import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './app/App.vue'
import { router } from './app/router'
import { useSessionStore } from './features/auth/session'
import { config } from './shared/config'
import { clearAllCacheLazy, pruneCacheLazy, startOfflineQueue, whenOfflineStarted } from './features/offline/lazy'
import { supabase } from './services/supabase'
import './shared/ui/base.css'

document.title = config.appName

const app = createApp(App)
app.use(createPinia())
await useSessionStore().init()
// Fila offline (ADR-0003) só para a equipe: ligada antes de abrir a primeira rota fora do portal, para os handlers
// estarem registrados quando a tela montar (PERF-02a: o portal do cliente não baixa o Dexie).
// Também as fontes Barlow: o portal fica com a fonte do sistema e não baixa webfont (PERF-02b).
router.beforeResolve(async (to) => {
  if (to.meta.portal === true) return
  void import('./shared/ui/fonts.css')
  await startOfflineQueue().catch(() => undefined)
})
app.use(router)
// Montar só com a rota inicial resolvida: antes disso o App via a rota vazia como "fora do portal" e montava o
// indicador da fila (baixando o Dexie) e a barra de avisos também no portal (PERF-03).
await router.isReady().catch(() => undefined)
app.mount('#app')

// Cache de leitura sai do aparelho também quando a sessão termina sem clicar em "Sair" (outra aba, expiração).
let lastUserId: string | null = null
supabase.auth.onAuthStateChange((event, s) => {
  const uid = s?.user.id ?? null
  // Sem usuário logado não há cache a preservar: limpa tudo, inclusive quando o app abre já sem sessão.
  // Vale também no portal: o Dexie só é baixado se houver banco local a limpar.
  if (event === 'SIGNED_OUT') {
    void clearAllCacheLazy().catch(() => undefined)
    whenOfflineStarted((m) => m.resetSyncState())
  }
  if (uid && uid !== lastUserId) void pruneCacheLazy(uid).catch(() => undefined)
  lastUserId = uid
  if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') whenOfflineStarted((m) => m.flush({ force: true }))
})
