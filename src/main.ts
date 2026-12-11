import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './app/App.vue'
import { router } from './app/router'
import { installLoadFailureHandlers } from './app/loadFailure'
import { useSessionStore } from './features/auth/session'
import { config } from './shared/config'
import { resetSyncState, setUserProvider, startSync, flush } from './features/offline/sync'
import { clearAllCache, pruneCache } from './features/offline/cache'
import { registerWbsHandlers } from './features/wbs/offline'
import { registerRdoHandlers } from './features/daily-reports/offline'
import { registerPhotoHandlers } from './features/photos/offline'
import { supabase } from './services/supabase'
import './shared/ui/base.css'

document.title = config.appName

const app = createApp(App)
app.use(createPinia())
await useSessionStore().init()
app.use(router)
// Chunk da rota que não baixa depois do mount: uma recarga automática por sessão e, se repetir, a tela de falha.
installLoadFailureHandlers(router, () => {
  app.unmount()
  ;(window as unknown as { __obra360BootFailure?: (reason?: string) => void }).__obra360BootFailure?.('download')
})
app.mount('#app')

// Fila offline (ADR-0003): a sessão local basta para saber de quem são as pendências, mesmo sem rede.
setUserProvider(async () => (await supabase.auth.getSession()).data.session?.user.id ?? null)
registerWbsHandlers()
registerRdoHandlers()
registerPhotoHandlers()
startSync()
// Cache de leitura sai do aparelho também quando a sessão termina sem clicar em "Sair" (outra aba, expiração).
let lastUserId: string | null = null
supabase.auth.onAuthStateChange((event, s) => {
  const uid = s?.user.id ?? null
  // Sem usuário logado não há cache a preservar: limpa tudo, inclusive quando o app abre já sem sessão.
  if (event === 'SIGNED_OUT') {
    void clearAllCache().catch(() => undefined)
    resetSyncState()
  }
  if (uid && uid !== lastUserId) void pruneCache(uid).catch(() => undefined)
  lastUserId = uid
  if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') void flush({ force: true })
})
