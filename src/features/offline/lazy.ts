// Fila offline e cache de leitura (Dexie, ADR-0003) carregados sob demanda (PERF-02a): o Portal do Cliente não
// baixa o Dexie. Este módulo não importa o Dexie; só o puxa quando a equipe entra numa rota interna ou quando há
// dados locais a limpar. A limpeza por usuário continua obrigatória (logout, troca de usuário, sessão encerrada).
import { OFFLINE_DB_NAME } from './names'

type Boot = typeof import('./boot')
let boot: Promise<Boot> | null = null

/** Liga a fila offline (handlers, sincronização). Idempotente; chamado na primeira rota da equipe. */
export function startOfflineQueue(): Promise<Boot> {
  boot ??= import('./boot').then((m) => { m.start(); return m })
    .catch((err: unknown) => { boot = null; throw err })
  return boot
}

/** Executa só se a fila já foi ligada neste aparelho/aba (sem baixar o Dexie à toa). */
export function whenOfflineStarted(action: (m: Boot) => unknown) {
  if (boot) void boot.then(action)
}

/** Há banco offline neste aparelho? Sem a API `indexedDB.databases()`, presume que sim: a limpeza nunca é pulada. */
export async function hasOfflineDb(): Promise<boolean> {
  if (boot) return true
  try {
    if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') return true
    return (await indexedDB.databases()).some((d) => d.name === OFFLINE_DB_NAME)
  } catch {
    return true
  }
}

async function withCache<T>(action: (cache: typeof import('./cache')) => Promise<T>): Promise<T | undefined> {
  if (!(await hasOfflineDb())) return undefined
  return action(await import('./cache'))
}

/** Logout: o cache de leitura do usuário sai do aparelho, mesmo que a fila nunca tenha sido ligada nesta aba. */
export const clearUserCacheLazy = (userId: string) => withCache((c) => c.clearUserCache(userId))
/** Sessão encerrada sem saber de quem: sai todo o cache. */
export const clearAllCacheLazy = () => withCache((c) => c.clearAllCache())
/** Login: cache de outra pessoa e cache vencido saem do aparelho. */
export const pruneCacheLazy = (userId: string) => withCache((c) => c.pruneCache(userId))

/** Envios ainda no aparelho para este usuário (aviso antes de sair). Sem banco local, não há nenhum. */
export async function pendingOpsCount(userId: string): Promise<number> {
  if (!(await hasOfflineDb())) return 0
  const { db } = await import('./db')
  return db.outbox.where('user_id').equals(userId).count()
}
