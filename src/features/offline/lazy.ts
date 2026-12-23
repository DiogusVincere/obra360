// Fila offline e cache de leitura (Dexie, ADR-0003) carregados sob demanda (PERF-02a): o Portal do Cliente não
// baixa o Dexie. Este módulo não importa o Dexie; só o puxa quando a equipe entra numa rota interna ou quando há
// dados locais a limpar. A limpeza por usuário continua obrigatória (logout, troca de usuário, sessão encerrada).
import { shallowRef } from 'vue'
import { cacheCleanupPending, cacheUntrusted, clearCacheRaw, freshEntry, markCacheCleanupPending, markCacheUntrusted, offlineDbExists,
  offlineDbState, unmarkCacheCleanupPending } from './rawDb'
import { isTabCondemned } from '@/services/pinnedUser'

type Boot = typeof import('./boot')
/** O que os eventos de sessão usam da fila (sync.ts). */
export type SyncControls = Pick<Boot, 'flush' | 'freezeSubmissions' | 'resetSyncState'>
let boot: Promise<Boot> | null = null
let syncLoaded: SyncControls | null = null

/**
 * A fila ligou nesta aba: só então o App baixa o indicador de envios. Antes disso, sem rede, o download dele também
 * falharia, e o componente assíncrono do Vue não tenta de novo: o indicador não voltaria junto com a fila.
 */
export const queueStarted = shallowRef(false)

/** Liga a fila offline (handlers, sincronização). Idempotente; chamado quando se sabe que a pessoa é da equipe. */
export function startOfflineQueue(): Promise<Boot> {
  boot ??= import('./boot').then(async (m) => {
    // Limpeza que FALHOU no boot do app: nova tentativa antes de a fila (e o cache) voltar a ser usada. Só a marca
    // de falha conta: a de "pendente" também existe enquanto a limpeza do login está em andamento, e aí apagaria o
    // cache do usuário atual.
    if (cacheUntrusted()) await runPendingCacheCleanup()
    // Sessão encerrada ou trocada enquanto o código baixava: a fila não liga nesta aba; o recarregamento a liga.
    if (!isTabCondemned()) {
      m.start()
      queueStarted.value = true
    }
    return m
  }).catch((err: unknown) => { boot = null; gate = null; retryLater(); throw err })
  return boot
}

export const QUEUE_RETRY_MS = 30_000
let retryMs = QUEUE_RETRY_MS
let retry: (() => void) | null = null
/** O código da fila não baixou: tenta de novo quando a internet voltar ou após um intervalo, que dobra a cada falha. */
function retryLater() {
  if (retry) return
  const timer = setTimeout(() => retry?.(), retryMs)
  retryMs *= 2
  retry = () => {
    clearTimeout(timer)
    window.removeEventListener('online', onOnline)
    retry = null
    void startOfflineQueue().catch(() => undefined)
  }
  window.addEventListener('online', onOnline)
}
const onOnline = () => retry?.()

export const QUEUE_WAIT_MS = 8_000
let gate: Promise<void> | null = null
/**
 * Espera da navegação pela fila, com limite: código que falha ou fica pendurado não prende a tela em "Carregando…".
 * O limite vale uma vez por tentativa; as próximas telas não esperam de novo pelo mesmo download pendurado.
 */
export function waitOfflineQueue(): Promise<void> {
  const started = startOfflineQueue().then(() => undefined, () => undefined)
  return gate ??= Promise.race([started, new Promise<void>((resolve) => setTimeout(resolve, QUEUE_WAIT_MS))])
}

/**
 * Antes de abrir uma rota. Telas da obra e dos cadastros: só da equipe, esperam a fila. Entrada (login, convite, "/",
 * início da empresa): ainda não se sabe se a pessoa é cliente. Ali a fila só liga, sem segurar a tela, se este aparelho
 * já tem banco local, onde pode haver envio pendente; senão, quem liga é a tela, ao saber que a pessoa é da equipe.
 */
export async function queueForRoute(to: { path: string; meta: Record<PropertyKey, unknown> }): Promise<void> {
  if (to.meta.portal === true) return
  if (/^\/org\/[^/]+\/./.test(to.path)) return waitOfflineQueue()
  void offlineDbState().then((state) => { if (state === 'sim') return startOfflineQueue() }).catch(() => undefined)
}

/** sync.ts avisa que foi carregado (por qualquer caminho, não só pelo boot): os eventos de sessão chegam a ele. */
export function noteSyncLoaded(controls: SyncControls) {
  syncLoaded = controls
}

/**
 * Executa só se a fila já está carregada nesta aba (sem baixar o Dexie à toa). Evento que chega antes do boot
 * (ex.: SIGNED_IN da recuperação da sessão) não se perde: `startSync` já faz um envio ao ligar a fila. Se o boot
 * falhou mas alguma tela carregou o sync.ts, o evento vai direto para ele (logout zera o estado da fila).
 */
export function whenOfflineStarted(action: (m: SyncControls) => unknown) {
  const target: Promise<SyncControls | null> = boot ? boot.catch(() => syncLoaded) : Promise.resolve(syncLoaded)
  void target.then((m) => m && action(m)).catch(() => undefined)
}

/**
 * Sair ou trocar de conta: congela a fila na hora se ela já está nesta aba (nenhum envio sai depois da tela bloqueada).
 * Se ainda está carregando, congela assim que ligar; no portal do cliente não há fila nem se baixa o Dexie.
 */
export function freezeQueue() {
  if (syncLoaded) syncLoaded.freezeSubmissions()
  else whenOfflineStarted((m) => m.freezeSubmissions())
}

let cacheLoaded = false
/** cache.ts avisa que foi carregado: a limpeza usa o Dexie que já está na aba e invalida as leituras em curso. */
export const noteCacheLoaded = () => { cacheLoaded = true }

/** Há banco offline neste aparelho? Sem a API `indexedDB.databases()`, presume que sim: a limpeza nunca é pulada. */
export async function hasOfflineDb(): Promise<boolean> {
  if (boot) return true
  return offlineDbExists()
}

/**
 * Limpeza do cache de leitura que não pode falhar em silêncio (ADR-0003). 1º pelo Dexie; se o chunk não carregar
 * (deploy novo, sem rede) ou o Dexie falhar, plano B com IndexedDB cru. A marca de "limpeza pendente" é gravada
 * antes e só sai quando um dos dois deu certo: se ambos falharem, o próximo boot limpa (runPendingCacheCleanup).
 */
async function withCache(action: (cache: typeof import('./cache')) => Promise<unknown>,
  keepRaw: Parameters<typeof clearCacheRaw>[0]): Promise<void> {
  const state = boot || cacheLoaded ? 'sim' : await offlineDbState()
  if (state === 'nao') return
  markCacheCleanupPending()
  // Sem saber se há banco (navegador sem indexedDB.databases()) e sem a fila ligada (portal do cliente): só o plano
  // B, que não baixa o Dexie e não cria o banco.
  if (state === 'incerto') {
    try {
      await clearCacheRaw(keepRaw)
    } catch (err) {
      markCacheUntrusted()
      throw err
    }
    unmarkCacheCleanupPending()
    return
  }
  try {
    await action(await import('./cache'))
  } catch (err) {
    console.warn('Limpeza do cache: usando o plano B.', err)
    try {
      await clearCacheRaw(keepRaw)
    } catch (rawErr) {
      markCacheUntrusted()
      throw rawErr
    }
  }
  unmarkCacheCleanupPending()
}

/** Logout: o cache de leitura do usuário sai do aparelho, mesmo que a fila nunca tenha sido ligada nesta aba. */
export const clearUserCacheLazy = (userId: string) =>
  withCache((c) => c.clearUserCache(userId), (e) => e.user_id !== userId)
/** Sessão encerrada sem saber de quem: sai todo o cache (`force`: sem dispensar a limpeza repetida). */
export const clearAllCacheLazy = (force = false) => {
  // Logout pelo botão "Sair" desta aba já limpou o cache do usuário: o SIGNED_OUT que vem logo depois não repete.
  if (!force && signOutCleanedAt && Date.now() - signOutCleanedAt < SIGN_OUT_WINDOW_MS) {
    signOutCleanedAt = 0
    return Promise.resolve()
  }
  return withCache((c) => c.clearAllCache(), () => false)
}

const SIGN_OUT_WINDOW_MS = 10_000
let signOutCleanedAt = 0
/** "Sair" desta aba: limpa o cache do usuário antes do signOut e dispensa a limpeza repetida do SIGNED_OUT. */
export async function clearCacheOnSignOut(userId: string) {
  await clearUserCacheLazy(userId)
  signOutCleanedAt = Date.now()
}
/** Login: cache de outra pessoa e cache vencido saem do aparelho (também no plano B). */
export const pruneCacheLazy = (userId: string) =>
  withCache((c) => c.pruneCache(userId), (e) => e.user_id === userId && freshEntry(e))

/**
 * No boot, antes de qualquer leitura: conclui a limpeza que ficou pendente (sem baixar o Dexie). Se falhar, a marca
 * fica e o cache segue não confiável: cachedRead e o rascunho do RDO não usam a cópia até uma limpeza dar certo
 * (nova tentativa ao ligar a fila e em cada limpeza de sessão).
 */
export async function runPendingCacheCleanup() {
  if (!cacheCleanupPending()) return
  try {
    await clearCacheRaw()
    unmarkCacheCleanupPending()
  } catch (err) {
    markCacheUntrusted()
    console.warn('Limpeza do cache: ainda pendente.', err)
  }
}

/** Envios ainda no aparelho para este usuário (aviso antes de sair). Sem banco local, não há nenhum. */
export async function pendingOpsCount(userId: string): Promise<number> {
  if (!(await hasOfflineDb())) return 0
  const { db } = await import('./db')
  return db.outbox.where('user_id').equals(userId).count()
}
