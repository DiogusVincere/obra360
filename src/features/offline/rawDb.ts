// Acesso ao banco local sem o Dexie: só o necessário para saber se ele existe (sem criá-lo).
import { OFFLINE_DB_NAME } from './names'

/** O banco local existe neste aparelho? Sem a API `indexedDB.databases()` (ou com erro), responde que sim. */
export async function offlineDbExists(): Promise<boolean> {
  try {
    if (typeof indexedDB === 'undefined') return false
    if (typeof indexedDB.databases !== 'function') return true
    return (await indexedDB.databases()).some((d) => d.name === OFFLINE_DB_NAME)
  } catch {
    return true
  }
}

type RawCacheEntry = { user_id?: string }
const PENDING_KEY = 'obra360:limpeza-cache-pendente'

/**
 * Plano B da limpeza (ADR-0003, LGPD): apaga entradas do store `cache` com IndexedDB cru, sem o chunk do Dexie
 * (que pode faltar: chunk velho depois de deploy, sem rede). Não cria o banco e nunca toca a fila (`outbox`).
 * `keep` diz o que fica; por padrão sai tudo.
 */
export function clearCacheRaw(keep: (entry: RawCacheEntry) => boolean = () => false): Promise<void> {
  return new Promise((resolve, reject) => {
    let missing = false
    const req = indexedDB.open(OFFLINE_DB_NAME)
    req.onupgradeneeded = () => {
      // O banco não existia: desfaz a criação e não há nada a limpar.
      missing = true
      req.transaction?.abort()
    }
    req.onerror = () => (missing ? resolve() : reject(req.error))
    req.onsuccess = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('cache')) { db.close(); resolve(); return }
      const tx = db.transaction('cache', 'readwrite')
      const cursor = tx.objectStore('cache').openCursor()
      cursor.onsuccess = () => {
        const c = cursor.result
        if (!c) return
        if (!keep(c.value as RawCacheEntry)) c.delete()
        c.continue()
      }
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error) }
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
  try { localStorage.removeItem(PENDING_KEY) } catch { /* idem */ }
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
