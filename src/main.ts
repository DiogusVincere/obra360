import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './app/App.vue'
import { router } from './app/router'
import { useSessionStore } from './features/auth/session'
import { config } from './shared/config'
import { resetSyncState, setUserProvider, startSync, flush } from './features/offline/sync'
import { clearAllCache, pruneCache } from './features/offline/cache'
import { registerWbsHandlers } from './features/wbs/offline'
import { registerRdoHandlers } from './features/daily-reports/offline'
import { registerPhotoHandlers } from './features/photos/offline'
import { supabase } from './services/supabase'
import { initPwa } from './app/pwa'
import { isPortalPath } from './features/offline/db'
import './shared/ui/base.css'

document.title = config.appName

// Antes de montar: um chunk que falhe na primeira navegação já encontra o listener.
initPwa()

const app = createApp(App)
app.use(createPinia())
await useSessionStore().init()
app.use(router)

// Fila offline (ADR-0003): a sessão local basta para saber de quem são as pendências, mesmo sem rede.
setUserProvider(async () => (await supabase.auth.getSession()).data.session?.user.id ?? null)
registerWbsHandlers()
registerRdoHandlers()
registerPhotoHandlers()

// O banco offline é só da equipe: no portal do cliente nada abre nem cria o IndexedDB.
// A fila só inicia na primeira rota que não seja do portal.
let offlineStarted = false
let lastUserId: string | null = null
function startOffline() {
  if (offlineStarted) return
  offlineStarted = true
  startSync()
  const uid = useSessionStore().user?.id ?? null
  if (uid) lastUserId = uid
  if (uid) void pruneCache(uid).catch(() => undefined)
}
router.afterEach((to) => { if (!isPortalPath(to.path)) startOffline() })

// Cache de leitura sai do aparelho também quando a sessão termina sem clicar em "Sair" (outra aba, expiração).
supabase.auth.onAuthStateChange((event, s) => {
  const uid = s?.user.id ?? null
  // Sem usuário logado não há cache a preservar: limpa tudo (não cria o banco se ele não existir).
  if (event === 'SIGNED_OUT') {
    void clearAllCache().catch(() => undefined)
    resetSyncState()
  }
  if (uid && uid !== lastUserId && offlineStarted) void pruneCache(uid).catch(() => undefined)
  lastUserId = uid
  if (offlineStarted && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED')) void flush({ force: true })
})
app.mount('#app')
