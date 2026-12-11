// Cache de leitura (ADR-0003): última versão vista de cada tela de campo, por usuário, para abrir sem rede.
import { db } from './db'
import { classifyFailure } from './errors'
import { readOnlyIdentity, readOnlyOffline } from './readOnlyMode'

/** Cache de leitura vale 30 dias; depois disso a tela pede conexão (minimização de dados no aparelho). */
export const CACHE_TTL_MS = 30 * 24 * 60 * 60_000

/**
 * Época do cache de leitura: sobe a cada limpeza (sair, trocar de conta, vencer a sessão). Uma leitura iniciada numa
 * época anterior (ex.: dados de A pedidos antes do logout) não grava depois da limpeza, nem repõe dado de outra pessoa.
 */
let cacheEpoch = 0
export const currentCacheEpoch = () => cacheEpoch
export function bumpCacheEpoch() { cacheEpoch++ }

/** Sem cópia deste dado no aparelho (modo só leitura). O nome faz `classifyFailure` tratá-lo como falta de rede. */
export class NoLocalCopyError extends Error {
  constructor() {
    super('Sem cópia neste aparelho. Conecte-se e entre de novo para carregar.')
    this.name = 'NetworkError'
  }
}

export type Cached<T> = { value: T; fromCache: boolean; savedAt: string | null }

export async function cachedRead<T>(key: string, userId: string | null, fetcher: () => Promise<T>,
  pack: (v: T) => unknown = (v) => v, unpack: (v: unknown) => T = (v) => v as T): Promise<Cached<T>> {
  const epoch = cacheEpoch
  // Modo só leitura (sem rede e login vencido): não toca a rede (o supabase-js seguraria a chamada pela renovação da
  // sessão); lê a cópia do aparelho ou diz com clareza que não há cópia.
  if (readOnlyOffline.value && userId) {
    // Só o dono congelado lê, e só linhas dele (uid da linha igual ao da identidade); troca de dono no meio recusa.
    const owner = readOnlyIdentity.value?.uid
    if (owner !== userId) throw new NoLocalCopyError()
    const hit = await db.cache.get(`${userId}:${key}`)
    if (!hit || hit.user_id !== owner || readOnlyIdentity.value?.uid !== owner || Date.now() - Date.parse(hit.saved_at) > CACHE_TTL_MS) throw new NoLocalCopyError()
    return { value: unpack(hit.value), fromCache: true, savedAt: hit.saved_at }
  }
  try {
    const value = await fetcher()
    if (userId && epoch === cacheEpoch && !readOnlyOffline.value) await db.cache.put({ key: `${userId}:${key}`, user_id: userId, value: pack(value), saved_at: new Date().toISOString() })
    return { value, fromCache: false, savedAt: null }
  } catch (err) {
    if (!userId || classifyFailure(err) !== 'network') throw err
    const hit = await db.cache.get(`${userId}:${key}`)
    if (!hit || Date.now() - Date.parse(hit.saved_at) > CACHE_TTL_MS) throw err
    return { value: unpack(hit.value), fromCache: true, savedAt: hit.saved_at }
  }
}

/** Ao sair, apaga o cache do usuário (dados da empresa não ficam no aparelho). A fila pendente fica. */
export async function clearUserCache(userId: string) {
  bumpCacheEpoch()
  await db.cache.where('user_id').equals(userId).delete()
}

/** Sessão encerrada sem saber de quem (ex.: token vencido ao abrir o app): sai todo o cache. A fila fica. */
export async function clearAllCache() {
  bumpCacheEpoch()
  await db.cache.clear()
}

/** Há alguma leitura guardada no aparelho? */
export async function hasCachedData() {
  return (await db.cache.count()) > 0
}

/** No login: cache de outra pessoa e cache vencido saem do aparelho. */
export async function pruneCache(currentUserId: string, now = Date.now()) {
  bumpCacheEpoch()
  await db.cache.filter((c) => c.user_id !== currentUserId || now - Date.parse(c.saved_at) > CACHE_TTL_MS).delete()
}

/** Quantos envios pendentes de outras pessoas estão guardados neste aparelho. */
export async function foreignPendingCount(currentUserId: string): Promise<number> {
  return db.outbox.filter((o) => o.user_id !== currentUserId).count()
}

/** Donos (uid) das leituras guardadas no aparelho; o modo só leitura só vale se for um único dono, o da sessão vencida. */
export async function cacheOwners(): Promise<string[]> {
  const owners = (await db.cache.orderBy('user_id').uniqueKeys()).map(String)
  // Registro sem user_id não aparece no índice: conta como dono desconhecido (recusa o modo só leitura).
  if (await db.cache.filter((c) => typeof c.user_id !== 'string' || !c.user_id).count() > 0) owners.push('')
  return owners
}
