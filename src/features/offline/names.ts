// Nome do banco IndexedDB da fila offline; separado para ser lido sem carregar o Dexie (lazy.ts).
export const OFFLINE_DB_NAME = 'obra360-offline'
// Validade da cópia de leitura no aparelho; aqui para o plano B da limpeza (rawDb.ts) também respeitar, sem o Dexie.
export const CACHE_TTL_MS = 30 * 24 * 60 * 60_000
