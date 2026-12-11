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
import { watchSessionCache } from './features/offline/sessionCache'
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
const storageKey = (supabase.auth as unknown as { storageKey: string }).storageKey
const sessionCache = watchSessionCache(supabase.auth, {
  clearAll: clearAllCache,
  prune: (uid) => pruneCache(uid),
  onSignedOut: resetSyncState,
  onSignedIn: () => void flush({ force: true }),
}, () => !!localStorage.getItem(storageKey))

const app = createApp(App)
app.use(createPinia())
const session = useSessionStore()
await session.init()
sessionCache.afterInit(session.session)
app.use(router)
app.mount('#app')
