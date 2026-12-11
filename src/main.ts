import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './app/App.vue'
import { router } from './app/router'
import { useSessionStore } from './features/auth/session'
import { config } from './shared/config'
import { resetSyncState, setUserProvider, startSync, flush } from './features/offline/sync'
import { clearAllCache, hasCachedData, pruneCache } from './features/offline/cache'
import { registerWbsHandlers } from './features/wbs/offline'
import { registerRdoHandlers } from './features/daily-reports/offline'
import { registerPhotoHandlers } from './features/photos/offline'
import { AUTH_STORAGE_KEY, supabase } from './services/supabase'
import { watchSessionCache } from './features/offline/sessionCache'
import { offlineDbExists } from './features/offline/rawDb'
import './shared/ui/base.css'

document.title = config.appName

// Fila offline (ADR-0003): a sessão local basta para saber de quem são as pendências, mesmo sem rede.
// Ligada antes do vigia abaixo, que pode pedir envio (flush) já no SIGNED_IN da recuperação da sessão.
setUserProvider(async () => (await supabase.auth.getSession()).data.session?.user.id ?? null)
registerWbsHandlers()
registerRdoHandlers()
registerPhotoHandlers()
startSync()

// Vigia do cache registrado antes de ler a sessão salva: um refresh inválido ao abrir o app emite SIGNED_OUT cedo.
const sessionCache = watchSessionCache(supabase.auth, {
  clearAll: clearAllCache,
  prune: (uid) => pruneCache(uid),
  // Só abre o banco se ele já existir neste aparelho, e só limpa se houver leitura guardada.
  hasData: async () => (await offlineDbExists()) && hasCachedData(),
  onSignedOut: resetSyncState,
  onSignedIn: () => void flush({ force: true }),
}, () => !!localStorage.getItem(AUTH_STORAGE_KEY))
import.meta.hot?.dispose(() => sessionCache.stop())

const app = createApp(App)
app.use(createPinia())
const session = useSessionStore()
await session.init()
// Em segundo plano: a abertura não espera o banco local.
void sessionCache.afterInit(session.session)
app.use(router)
app.mount('#app')
