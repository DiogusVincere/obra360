// Cache de leitura (ADR-0003): última versão vista de cada tela de campo, por usuário, para abrir sem rede.
import { db, offlineDbExists } from './db'
import { classifyFailure } from './errors'
import { readOnlyIdentity, readOnlyOffline } from './readOnlyMode'

/** Cache de leitura vale 30 dias; depois disso a tela pede conexão (minimização de dados no aparelho). */
import { CACHE_TTL_MS } from './names'
import { cacheUntrusted } from './rawDb'

export { CACHE_TTL_MS }

/** Sem cópia deste dado no aparelho (modo só leitura). O nome faz `classifyFailure` tratá-lo como falta de rede. */
export class NoLocalCopyError extends Error {
  constructor() {
    super('Sem cópia neste aparelho. Conecte-se e entre de novo para carregar.')
    this.name = 'NetworkError'
  }
}

export type Cached<T> = { value: T; fromCache: boolean; savedAt: string | null }

// Época do cache (mesmos nomes do #36): sobe a cada limpeza (logout, troca de conta, sessão encerrada). Resposta de
// leitura iniciada numa época anterior não grava cópia: dado de quem saiu não volta para o aparelho.
let cacheEpoch = 0
export const currentCacheEpoch = () => cacheEpoch
export function bumpCacheEpoch() {
  cacheEpoch++
  // Leituras em curso da época que acabou: cancela (não gravam nada e não ficam penduradas).
  for (const r of running.values()) r.controller.abort()
  running.clear()
}

/**
 * Login (pruneCache): só as leituras de OUTRA pessoa param e não gravam. As do usuário atual seguem: cancelá-las
 * deixava a primeira tela com "AbortError" quando a poda do login corria junto com a leitura (integração #36 + #44).
 */
function dropOtherUsersReads(currentUserId: string) {
  for (const [id, r] of running) {
    if (r.userId === currentUserId) continue
    stale.add(id)
    r.controller.abort()
    running.delete(id)
  }
}

/**
 * Tempo-limite de uma leitura quando HÁ cópia no aparelho: Wi-Fi sem internet ou rede que descarta pacotes deixam o
 * fetch pendurado por dezenas de segundos, e o modo campo não espera. Sem cópia, a leitura segue esperando a rede
 * (no 4G lento ela pode passar disso e ainda assim responder).
 */
export const CACHE_READ_TIMEOUT_MS = 2_500
/** Limite de uma leitura que continua em segundo plano depois de a tela usar a cópia (ou que não tem cópia). */
export const BACKGROUND_READ_LIMIT_MS = 30_000

export type CachedReadOptions = {
  /** Ignora o navigator.onLine (que às vezes erra: VPN, WebView) e tenta o servidor ("Tentar de novo"). */
  force?: boolean
  timeoutMs?: number
  /**
   * A tela já usou a cópia e a resposta do servidor chegou depois com recusa (401/403, permissão revogada): a cópia
   * sai do aparelho e a tela é avisada para sair do dado guardado e seguir a regra de sessão/permissão.
   */
  onLateRefusal?: (err: unknown) => void
  /** Cancelamento por quem chama (tela desmontada, leitura substituída). */
  signal?: AbortSignal
}

const offlineError = () => Object.assign(new Error('Sem conexão'), { status: 0 })

// Última leitura de cada cópia (latest-wins): resposta de uma leitura mais antiga não sobrescreve a de uma mais nova.
let sequence = 0
const latest = new Map<string, number>()
const running = new Map<number, { controller: AbortController; userId: string | null }>()
const stale = new Set<number>()

async function readCopy<T>(userId: string, key: string, unpack: (v: unknown) => T): Promise<Cached<T> | null> {
  // Limpeza que falhou: a cópia não é confiável até uma limpeza dar certo.
  if (cacheUntrusted()) return null
  const hit = await db.cache.get(`${userId}:${key}`)
  if (!hit || Date.now() - Date.parse(hit.saved_at) > CACHE_TTL_MS) return null
  return { value: unpack(hit.value), fromCache: true, savedAt: hit.saved_at }
}

/**
 * Lê do servidor e guarda a cópia; sem rede (ou rede pendurada, com cópia), devolve a cópia do aparelho.
 * Resposta do servidor que não é falha de rede (401/403, recusa) nunca cai na cópia, e a cópia daquela tela sai do
 * aparelho: permissão revogada não continua valendo offline. Isso vale também quando a recusa chega depois de a
 * tela já ter usado a cópia (onLateRefusal).
 */
export async function cachedRead<T>(key: string, userId: string | null, fetcher: (signal: AbortSignal) => Promise<T>,
  pack: (v: T) => unknown = (v) => v, unpack: (v: unknown) => T = (v) => v as T,
  { force = false, timeoutMs = CACHE_READ_TIMEOUT_MS, onLateRefusal, signal }: CachedReadOptions = {}): Promise<Cached<T>> {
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
  const fullKey = `${userId}:${key}`
  const dropCopy = () => (userId ? db.cache.delete(fullKey).catch(() => undefined) : Promise.resolve())
  const fallback = async (err: unknown) => {
    if (!userId) throw err
    if (classifyFailure(err) !== 'network') {
      await dropCopy()
      throw err
    }
    const copy = await readCopy(userId, key, unpack)
    if (!copy) throw err
    return copy
  }
  // Aparelho sabidamente sem rede: nem tenta (a 1ª ida falharia de qualquer jeito); vai direto para a cópia local.
  if (!force && typeof navigator !== 'undefined' && navigator.onLine === false) return fallback(offlineError())

  const epoch = cacheEpoch
  const id = ++sequence
  if (userId) latest.set(fullKey, id)
  const controller = new AbortController()
  running.set(id, { controller, userId })
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  const limit = setTimeout(abort, BACKGROUND_READ_LIMIT_MS)
  const current = () => epoch === cacheEpoch && !stale.has(id) && (!userId || latest.get(fullKey) === id)
  // Pela fila de microtarefas: um erro síncrono do fetcher vira rejeição e passa pela mesma regra (rede x recusa).
  const live = Promise.resolve().then(() => fetcher(controller.signal)).then(async (value) => {
    if (userId && current() && !readOnlyOffline.value) await db.cache.put({ key: fullKey, user_id: userId, value: pack(value), saved_at: new Date().toISOString() })
    return { value, fromCache: false, savedAt: null } as Cached<T>
  })
  // A leitura pendurada pode terminar (ou falhar) depois que a tela já usou a cópia: não vira rejeição solta.
  live.catch(() => undefined).finally(() => {
    clearTimeout(limit)
    running.delete(id)
    stale.delete(id)
    signal?.removeEventListener('abort', abort)
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  const slow = new Promise<'lenta'>((resolve) => { timer = setTimeout(() => resolve('lenta'), timeoutMs) })
  try {
    const first = await Promise.race([live, slow])
    if (first !== 'lenta') return first
    const copy = userId ? await readCopy(userId, key, unpack) : null
    if (!copy) return await live
    // A tela segue com a cópia; se o servidor recusar depois, a recusa vence: cópia apagada e tela avisada.
    live.catch(async (err: unknown) => {
      if (classifyFailure(err) === 'network' || epoch !== cacheEpoch) return
      await dropCopy()
      onLateRefusal?.(err)
    })
    return copy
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
  dropOtherUsersReads(currentUserId)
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
