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
