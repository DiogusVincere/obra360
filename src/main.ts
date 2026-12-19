import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './app/App.vue'
import { router } from './app/router'
import { installLoadFailureHandlers, showBootFailure } from './app/loadFailure'
import { useSessionStore } from './features/auth/session'
import { config } from './shared/config'
import { clearAllCacheLazy, hasOfflineDb, pruneCacheLazy, queueForRoute, runPendingCacheCleanup, whenOfflineStarted } from './features/offline/lazy'
import { capturePreExchange } from './features/auth/callbackFailure'
import { clearLegacyNext } from './features/auth/next'
import { AUTH_STORAGE_KEY, supabase } from './services/supabase'
import { watchSessionCache } from './features/offline/sessionCache'
import { setCleanupBarrier } from './features/offline/cleanupBarrier'
import { initPwa } from './app/pwa'
import { warnBeforeUnload } from './app/unsavedGuard'
import './shared/ui/base.css'

capturePreExchange(AUTH_STORAGE_KEY)
document.title = config.appName
// Antes da limpeza abaixo, que pode demorar: a troca de versão feita por outra aba não pode passar despercebida.
initPwa()
window.addEventListener('beforeunload', warnBeforeUnload)
// Limpeza de cache que ficou pendente (logout sem o chunk do Dexie e sem IndexedDB): antes de qualquer leitura.
await runPendingCacheCleanup()
clearLegacyNext()

// Vigia do cache registrado antes de ler a sessão salva: um refresh inválido ao abrir o app emite SIGNED_OUT cedo.
// Vale também no portal: o Dexie só é baixado se houver banco local a limpar.
const sessionCache = watchSessionCache(supabase.auth, {
  clearAll: clearAllCacheLazy,
  prune: pruneCacheLazy,
  // Só limpa se o banco local já existir neste aparelho (sem baixar o Dexie nem criar o banco).
  hasData: hasOfflineDb,
  onSignedOut: () => whenOfflineStarted((m) => m.resetSyncState()),
  // Fora do callback do supabase-js (que roda sob o lock de auth): flush lê a sessão e esperaria por esse mesmo lock.
  onSignedIn: () => { setTimeout(() => whenOfflineStarted((m) => m.flush({ force: true })), 0) },
  onClearFailed: (error) => console.warn('Limpeza do cache local falhou; será refeita.', error),
}, () => !!localStorage.getItem(AUTH_STORAGE_KEY))
setCleanupBarrier(() => sessionCache.settled())
import.meta.hot?.dispose(() => sessionCache.stop())

const app = createApp(App)
app.use(createPinia())
const session = useSessionStore()
await session.init()
// Em segundo plano: a abertura não espera o banco local.
void sessionCache.afterInit(session.session)
// Fila offline (ADR-0003) só para a equipe: ligada antes de abrir a primeira tela da obra, para os handlers estarem
// registrados quando a tela montar (PERF-02a: o cliente não baixa o Dexie, nem passando pelo login).
// Também as fontes Barlow: o portal fica com a fonte do sistema e não baixa webfont (PERF-02b).
// PERF-04: o download da fila começa já no início da navegação, junto com o chunk da tela (antes era uma 3ª onda
// de JavaScript, só depois de a tela carregar), pela mesma regra de rotas. O beforeResolve abaixo continua esperando por ela (com limite).
const stopEarly = router.beforeEach((to) => { void queueForRoute(to) })
const stopGuard = router.beforeResolve(async (to) => {
  if (to.meta.portal === true) return
  // Sem rede a tela fica com a fonte do sistema; a próxima navegação tenta de novo.
  void import('./shared/ui/fonts.css').catch(() => undefined)
  await queueForRoute(to)
})
import.meta.hot?.dispose(() => { stopEarly(); stopGuard() })
app.use(router)
// Código de uma rota que não baixa: com tela aberta, só avisa; na primeira rota da abertura, esta é a tela de falha.
// Antes de esperar a primeira rota: a falha dela acontece durante a espera abaixo.
installLoadFailureHandlers(router, (reason) => showBootFailure(() => app.unmount(), reason))
// Montar só com a rota inicial resolvida: antes disso o App via a rota vazia (START_LOCATION) como "fora do portal"
// e montava o indicador da fila, baixando o Dexie e criando o banco local também no portal. Enquanto isso, o
// index.html mostra "Carregando o app…" (sem tela branca na rede fraca do campo).
// Primeira rota que falhou: não monta, para não cobrir a tela de falha (ou a recarga automática em curso).
await router.isReady().then(() => { app.mount('#app') }, () => undefined)
