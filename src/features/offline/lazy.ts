// Fila offline e cache de leitura (Dexie, ADR-0003) carregados sob demanda (PERF-02a): o Portal do Cliente não
// baixa o Dexie. Este módulo não importa o Dexie; só o puxa quando a equipe entra numa rota interna ou quando há
// dados locais a limpar. A limpeza por usuário continua obrigatória (logout, troca de usuário, sessão encerrada).
import { cacheCleanupPending, clearCacheRaw, markCacheCleanupPending, offlineDbExists, unmarkCacheCleanupPending } from './rawDb'

type Boot = typeof import('./boot')
let boot: Promise<Boot> | null = null

/** Liga a fila offline (handlers, sincronização). Idempotente; chamado na primeira rota da equipe. */
export function startOfflineQueue(): Promise<Boot> {
  boot ??= import('./boot').then((m) => { m.start(); return m })
    .catch((err: unknown) => { boot = null; throw err })
  return boot
}

/**
 * Executa só se a fila já foi ligada neste aparelho/aba (sem baixar o Dexie à toa). Evento que chega antes do boot
 * (ex.: SIGNED_IN da recuperação da sessão) não se perde: `startSync` já faz um envio ao ligar a fila.
 */
export function whenOfflineStarted(action: (m: Boot) => unknown) {
  if (boot) void boot.then(action).catch(() => undefined)
}

/** Há banco offline neste aparelho? Sem a API `indexedDB.databases()`, presume que sim: a limpeza nunca é pulada. */
export async function hasOfflineDb(): Promise<boolean> {
  if (boot) return true
  return offlineDbExists()
}

/** Há leitura guardada a limpar? Só baixa o Dexie se o banco já existir neste aparelho. */
export async function hasCachedDataLazy(): Promise<boolean> {
  if (!(await hasOfflineDb())) return false
  return (await import('./cache')).hasCachedData()
}

/**
 * Limpeza do cache de leitura que não pode falhar em silêncio (ADR-0003). 1º pelo Dexie; se o chunk não carregar
 * (deploy novo, sem rede) ou o Dexie falhar, plano B com IndexedDB cru. A marca de "limpeza pendente" é gravada
 * antes e só sai quando um dos dois deu certo: se ambos falharem, o próximo boot limpa (runPendingCacheCleanup).
 */
async function withCache(action: (cache: typeof import('./cache')) => Promise<unknown>,
  keepRaw: Parameters<typeof clearCacheRaw>[0]): Promise<void> {
  if (!(await hasOfflineDb())) return
  markCacheCleanupPending()
  try {
    await action(await import('./cache'))
  } catch (err) {
    console.warn('Limpeza do cache falhou no 1º plano; limpando pelo IndexedDB direto.', err)
    try {
      await clearCacheRaw(keepRaw)
    } catch (rawErr) {
      markCacheCleanupPending()
      throw rawErr
    }
  }
  unmarkCacheCleanupPending()
}

/** Logout: o cache de leitura do usuário sai do aparelho, mesmo que a fila nunca tenha sido ligada nesta aba. */
export const clearUserCacheLazy = (userId: string) =>
  withCache((c) => c.clearUserCache(userId), (e) => e.user_id !== userId)
/** Sessão encerrada sem saber de quem: sai todo o cache. */
export const clearAllCacheLazy = () => withCache((c) => c.clearAllCache(), () => false)
/** Login: cache de outra pessoa e cache vencido saem do aparelho (no plano B, só o de outra pessoa). */
export const pruneCacheLazy = (userId: string) =>
  withCache((c) => c.pruneCache(userId), (e) => e.user_id === userId)

/** No boot, antes de qualquer leitura: conclui a limpeza que ficou pendente (sem baixar o Dexie). */
export async function runPendingCacheCleanup() {
  if (!cacheCleanupPending()) return
  try {
    await clearCacheRaw()
    unmarkCacheCleanupPending()
  } catch (err) {
    console.warn('Limpeza pendente do cache ainda não foi possível.', err)
  }
}

/** Envios ainda no aparelho para este usuário (aviso antes de sair). Sem banco local, não há nenhum. */
export async function pendingOpsCount(userId: string): Promise<number> {
  if (!(await hasOfflineDb())) return 0
  const { db } = await import('./db')
  return db.outbox.where('user_id').equals(userId).count()
}
