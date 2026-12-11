// Cache de leitura (ADR-0003): última versão vista de cada tela de campo, por usuário, para abrir sem rede.
import { db, offlineDbExists } from './db'
import { classifyFailure } from './errors'
import { readOnlyOffline } from './readOnlyMode'

/** Cache de leitura vale 30 dias; depois disso a tela pede conexão (minimização de dados no aparelho). */
export const CACHE_TTL_MS = 30 * 24 * 60 * 60_000

/**
 * Época do cache de leitura: sobe a cada limpeza (sair, trocar de conta, vencer a sessão). Uma leitura iniciada numa
 * época anterior (ex.: dados de A pedidos antes do logout) não grava depois da limpeza, nem repõe dado de outra pessoa.
 */
let cacheEpoch = 0
export const currentCacheEpoch = () => cacheEpoch
export function bumpCacheEpoch() { cacheEpoch++ }

export type Cached<T> = { value: T; fromCache: boolean; savedAt: string | null }

/**
 * Tempo-limite de uma leitura quando HÁ cópia no aparelho: Wi-Fi sem internet ou rede que descarta pacotes deixam o
 * fetch pendurado por dezenas de segundos, e o modo campo não espera. Sem cópia, a leitura segue esperando a rede
 * (no 4G lento ela pode passar disso e ainda assim responder).
 */
export const CACHE_READ_TIMEOUT_MS = 2_500

export type CachedReadOptions = {
  /** Ignora o navigator.onLine (que às vezes erra: VPN, WebView) e tenta o servidor ("Tentar de novo"). */
  force?: boolean
  timeoutMs?: number
}

const offlineError = () => Object.assign(new Error('Sem conexão'), { status: 0 })

async function readCopy<T>(userId: string, key: string, unpack: (v: unknown) => T): Promise<Cached<T> | null> {
  const hit = await db.cache.get(`${userId}:${key}`)
  if (!hit || Date.now() - Date.parse(hit.saved_at) > CACHE_TTL_MS) return null
  return { value: unpack(hit.value), fromCache: true, savedAt: hit.saved_at }
}

/**
 * Lê do servidor e guarda a cópia; sem rede (ou rede pendurada, com cópia), devolve a cópia do aparelho.
 * Resposta do servidor que não é falha de rede (401/403, recusa) nunca cai na cópia, e a cópia daquela tela sai do
 * aparelho: permissão revogada não continua valendo offline.
 */
export async function cachedRead<T>(key: string, userId: string | null, fetcher: () => Promise<T>,
  pack: (v: T) => unknown = (v) => v, unpack: (v: unknown) => T = (v) => v as T,
  { force = false, timeoutMs = CACHE_READ_TIMEOUT_MS }: CachedReadOptions = {}): Promise<Cached<T>> {
  const epoch = cacheEpoch
  const fallback = async (err: unknown) => {
    if (!userId) throw err
    if (classifyFailure(err) !== 'network') {
      await db.cache.delete(`${userId}:${key}`).catch(() => undefined)
      throw err
    }
    const copy = await readCopy(userId, key, unpack)
    if (!copy) throw err
    return copy
  }
  // Aparelho sabidamente sem rede: nem tenta (a 1ª ida falharia de qualquer jeito); vai direto para a cópia local.
  if (!force && typeof navigator !== 'undefined' && navigator.onLine === false) return fallback(offlineError())

  const live = fetcher().then(async (value) => {
    if (userId && epoch === cacheEpoch && !readOnlyOffline.value) await db.cache.put({ key: `${userId}:${key}`, user_id: userId, value: pack(value), saved_at: new Date().toISOString() })
    return { value, fromCache: false, savedAt: null } as Cached<T>
  })
  // A leitura pendurada pode terminar (ou falhar) depois que a tela já usou a cópia: não vira rejeição solta.
  live.catch(() => undefined)
  let timer: ReturnType<typeof setTimeout> | undefined
  const slow = new Promise<'lenta'>((resolve) => { timer = setTimeout(() => resolve('lenta'), timeoutMs) })
  try {
    const first = await Promise.race([live, slow])
    if (first !== 'lenta') return first
    const copy = userId ? await readCopy(userId, key, unpack) : null
    return copy ?? await live
  } catch (err) {
    return fallback(err)
  } finally {
    clearTimeout(timer)
  }
}

/** Ao sair, apaga o cache do usuário (dados da empresa não ficam no aparelho). A fila pendente fica. */
export async function clearUserCache(userId: string) {
  bumpCacheEpoch()
  if (await offlineDbExists() === false) return // nada a apagar; não cria o banco (ex.: portal)
  await db.cache.where('user_id').equals(userId).delete()
}

/** Sessão encerrada sem saber de quem (ex.: token vencido ao abrir o app): sai todo o cache. A fila fica. */
export async function clearAllCache() {
  bumpCacheEpoch()
  if (await offlineDbExists() === false) return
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
