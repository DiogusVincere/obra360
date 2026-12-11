import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './app/App.vue'
import { router } from './app/router'
import { installLoadFailureHandlers } from './app/loadFailure'
import { useSessionStore } from './features/auth/session'
import { config } from './shared/config'
import { clearAllCacheLazy, hasCachedDataLazy, pruneCacheLazy, runPendingCacheCleanup, startOfflineQueue, whenOfflineStarted } from './features/offline/lazy'
import { capturePreExchange } from './features/auth/callbackFailure'
import { clearLegacyNext } from './features/auth/next'
import { AUTH_STORAGE_KEY, supabase } from './services/supabase'
import { watchSessionCache } from './features/offline/sessionCache'
import { initPwa } from './app/pwa'
import { setCleanupBarrier } from './features/offline/cleanupBarrier'
import './shared/ui/base.css'

capturePreExchange(AUTH_STORAGE_KEY)
document.title = config.appName
// Limpeza de cache que ficou pendente (logout sem o chunk do Dexie e sem IndexedDB): antes de qualquer leitura.
await runPendingCacheCleanup()
clearLegacyNext()

// Vigia do cache registrado antes de ler a sessão salva: um refresh inválido ao abrir o app emite SIGNED_OUT cedo.
// Vale também no portal: o Dexie só é baixado se houver banco local a limpar.
const sessionCache = watchSessionCache(supabase.auth, {
  clearAll: clearAllCacheLazy,
  prune: (uid) => pruneCacheLazy(uid),
  // Só abre o banco se ele já existir neste aparelho (offlineDbExists, sem baixar o Dexie) e só limpa se houver leitura guardada.
  hasData: hasCachedDataLazy,
  onSignedOut: () => whenOfflineStarted((m) => m.resetSyncState()),
  // Fora do callback do supabase-js (que roda sob o lock de auth): flush lê a sessão e esperaria por esse mesmo lock.
  onSignedIn: () => { setTimeout(() => whenOfflineStarted((m) => m.flush({ force: true })), 0) },
  onClearFailed: (error) => console.warn('Limpeza do cache local falhou; será refeita.', error),
}, () => !!localStorage.getItem(AUTH_STORAGE_KEY))
setCleanupBarrier(() => sessionCache.settled())
import.meta.hot?.dispose(() => sessionCache.stop())

// Antes de montar: um chunk que falhe na primeira navegação já encontra o listener.
initPwa()

const app = createApp(App)
app.use(createPinia())
const session = useSessionStore()
await session.init()
// Em segundo plano: a abertura não espera o banco local.
void sessionCache.afterInit(session.session)
// Fila offline (ADR-0003) só para a equipe: ligada antes de abrir a primeira rota fora do portal, para os handlers
// estarem registrados quando a tela montar (PERF-02a: o portal do cliente não baixa o Dexie).
// Também as fontes Barlow: o portal fica com a fonte do sistema e não baixa webfont (PERF-02b).
// PERF-04: o download da fila começa já no início da navegação, junto com o chunk da tela (antes era uma 3ª onda
// de JavaScript, só depois de a tela carregar). O beforeResolve abaixo continua esperando por ela.
const stopEarly = router.beforeEach((to) => {
  if (to.meta.portal !== true) void startOfflineQueue().catch(() => undefined)
})
const stopGuard = router.beforeResolve(async (to) => {
  if (to.meta.portal === true) return
  void import('./shared/ui/fonts.css')
  await startOfflineQueue().catch(() => undefined)
})
import.meta.hot?.dispose(() => { stopEarly(); stopGuard() })
app.use(router)
// Chunk da rota que não baixa depois do mount: uma recarga automática por sessão e, se repetir, a tela de falha.
// Com o #32 o app só monta depois da rota inicial: a falha pode vir antes do mount, e aí o mount não pode cobrir a tela.
let mounted = false
let failed = false
installLoadFailureHandlers(router, () => {
  failed = true
  if (mounted) app.unmount()
  ;(window as unknown as { __obra360BootFailure?: (reason?: string) => void }).__obra360BootFailure?.('download')
})
// Montar só com a rota inicial resolvida: antes disso o App via a rota vazia (START_LOCATION) como "fora do portal"
// e montava o indicador da fila, baixando o Dexie e criando o banco local também no portal. Enquanto isso, o
// index.html mostra "Carregando…" (sem tela branca na rede fraca do campo).
await router.isReady().catch(() => undefined)
if (!failed) {
  app.mount('#app')
  mounted = true
}
