// Acesso ao banco local sem o Dexie: só o necessário para saber se ele existe (sem criá-lo) e para o plano B da
// limpeza do cache.
import { CACHE_TTL_MS, OFFLINE_DB_NAME } from './names'

/** 'incerto': o navegador não lista os bancos (sem `indexedDB.databases()`, ou com erro). */
export type OfflineDbState = 'sim' | 'nao' | 'incerto'

export async function offlineDbState(): Promise<OfflineDbState> {
  try {
    if (typeof indexedDB === 'undefined') return 'nao'
    if (typeof indexedDB.databases !== 'function') return 'incerto'
    return (await indexedDB.databases()).some((d) => d.name === OFFLINE_DB_NAME) ? 'sim' : 'nao'
  } catch {
    return 'incerto'
  }
}

/** O banco local existe neste aparelho? Na dúvida responde que sim: a limpeza nunca é pulada. */
export async function offlineDbExists(): Promise<boolean> {
  return (await offlineDbState()) !== 'nao'
}

export type RawCacheEntry = { user_id?: string; saved_at?: string }
const PENDING_KEY = 'obra360:limpeza-cache-pendente'
/** Limpeza que FALHOU (não só em andamento): a cópia do aparelho fica sem uso até uma limpeza dar certo. */
const UNTRUSTED_KEY = 'obra360:cache-nao-confiavel'
/** Tempo máximo do plano B: outra aba trocando a versão do banco (onblocked) não pode prender o boot ou o logout. */
export const RAW_CLEAR_TIMEOUT_MS = 10_000

/** A cópia ainda vale? (mesma regra do cache.ts, sem o Dexie) */
export const freshEntry = (e: RawCacheEntry, now = Date.now()) =>
  typeof e.saved_at === 'string' && now - Date.parse(e.saved_at) <= CACHE_TTL_MS

/**
 * Plano B da limpeza (ADR-0003, LGPD): apaga entradas do store `cache` com IndexedDB cru, sem o chunk do Dexie
 * (que pode faltar: chunk velho depois de deploy, sem rede). Não cria o banco e nunca toca a fila (`outbox`).
 * `keep` diz o que fica; por padrão sai tudo. Registro sem dono ou corrompido chega a `keep` como objeto vazio.
 * Sempre termina: bloqueio por outra aba ou demora acima de RAW_CLEAR_TIMEOUT_MS vira erro.
 */
export function clearCacheRaw(keep: (entry: RawCacheEntry) => boolean = () => false): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { resolve(); return }
    let settled = false
    let db: IDBDatabase | null = null
    const finish = (err?: unknown) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      db?.close()
      if (err === undefined) resolve()
      else reject(err instanceof Error || err instanceof DOMException ? err : new Error('Limpeza do cache falhou.'))
    }
    const timer = setTimeout(() => finish(new Error('Limpeza do cache demorou demais.')), RAW_CLEAR_TIMEOUT_MS)
    let missing = false
    let req: IDBOpenDBRequest
    try { req = indexedDB.open(OFFLINE_DB_NAME) } catch (err) { finish(err ?? new Error('indexedDB.open falhou.')); return }
    req.onblocked = () => finish(new Error('Banco local bloqueado por outra aba.'))
    req.onupgradeneeded = () => {
      // O banco não existia: desfaz a criação e não há nada a limpar.
      missing = true
      req.transaction?.abort()
    }
    req.onerror = () => (missing ? finish() : finish(req.error ?? new Error('Banco local indisponível.')))
    req.onsuccess = () => {
      db = req.result
      // Resposta que chegou depois do tempo-limite ou do bloqueio: só fecha a conexão.
      if (settled) { db.close(); return }
      if (!db.objectStoreNames.contains('cache')) { finish(); return }
      try {
        const tx = db.transaction('cache', 'readwrite')
        const cursor = tx.objectStore('cache').openCursor()
        cursor.onsuccess = () => {
          const c = cursor.result
          if (!c) return
          const value: unknown = c.value
          const entry = value && typeof value === 'object' ? value as RawCacheEntry : {}
          let stays: boolean
          try { stays = keep(entry) } catch { stays = false }
          if (!stays) c.delete()
          c.continue()
        }
        tx.oncomplete = () => finish()
        tx.onerror = tx.onabort = () => finish(tx.error ?? new Error('Transação da limpeza abortada.'))
      } catch (err) {
        finish(err)
      }
    }
  })
}

/** Marca "limpeza pendente": se nem o plano B der certo, o próximo boot limpa todo o cache antes de qualquer leitura. */
export function markCacheCleanupPending() {
  try { localStorage.setItem(PENDING_KEY, '1') } catch { /* sem localStorage: nada a marcar */ }
}
export function cacheCleanupPending() {
  try { return localStorage.getItem(PENDING_KEY) === '1' } catch { return false }
}
export function unmarkCacheCleanupPending() {
  try {
    localStorage.removeItem(PENDING_KEY)
    localStorage.removeItem(UNTRUSTED_KEY)
  } catch { /* idem */ }
}
export function markCacheUntrusted() {
  try { localStorage.setItem(UNTRUSTED_KEY, '1') } catch { /* sem localStorage: nada a marcar */ }
}
/**
 * A cópia do aparelho não é confiável (uma limpeza obrigatória falhou)? A marca de "pendente" sozinha não basta: ela
 * também existe enquanto uma limpeza está em andamento (login, logout), e aí a cópia do usuário atual vale.
 */
export function cacheUntrusted() {
  try { return localStorage.getItem(UNTRUSTED_KEY) === '1' } catch { return false }
}

/**
 * Donos (uid) das leituras guardadas, com IndexedDB cru (sem Dexie): a abertura em modo só leitura decide aqui sem
 * baixar o chunk offline. Registro sem user_id vem como '' (dono desconhecido: recusa o modo). Banco ausente: [].
 */
export function cacheOwnersRaw(): Promise<string[]> {
  return new Promise((resolve, reject) => {
    let missing = false
    const req = indexedDB.open(OFFLINE_DB_NAME)
    req.onupgradeneeded = () => { missing = true; req.transaction?.abort() }
    req.onerror = () => (missing ? resolve([]) : reject(req.error))
    req.onsuccess = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('cache')) { db.close(); resolve([]); return }
      const owners = new Set<string>()
      const tx = db.transaction('cache', 'readonly')
      const cursor = tx.objectStore('cache').openCursor()
      cursor.onsuccess = () => {
        const c = cursor.result
        if (!c) return
        const uid = (c.value as RawCacheEntry).user_id
        owners.add(typeof uid === 'string' ? uid : '')
        c.continue()
      }
      tx.oncomplete = () => { db.close(); resolve([...owners]) }
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error) }
    }
  })
}
