// Armazenamento local do aparelho (ADR-0003): fila de envios e cache de leitura, em IndexedDB via Dexie.
import Dexie, { type EntityTable } from 'dexie'
import { OFFLINE_DB_NAME } from './names'

export const OFFLINE_DB_NAME = 'obra360-offline'

export type OutboxStatus = 'pending' | 'error'

/** Operação salva no aparelho, enviada ao servidor por RPC idempotente (mesmo op_id = mesmo efeito). */
export type OutboxOp = {
  op_id: string
  type: string
  payload: unknown
  user_id: string
  org_id: string
  project_id: string | null
  /** Rótulo curto para a lista de pendências ("Progresso: Pilares → 40%"). */
  label: string
  /** Chave do item afetado (ex.: id do serviço), para marcar "salvo no aparelho" na tela. */
  target_id: string | null
  created_at_device: string
  attempts: number
  status: OutboxStatus
  next_attempt_at: number
  last_error: string | null
}

/** Bytes de um envio (ex.: variantes da foto), apagados junto com a operação da fila. */
export type OutboxFiles = { op_id: string; files: Record<string, { bytes: ArrayBuffer; type: string }> }

export type CacheEntry = { key: string; user_id: string; value: unknown; saved_at: string }

export class OfflineDb extends Dexie {
  outbox!: EntityTable<OutboxOp, 'op_id'>
  cache!: EntityTable<CacheEntry, 'key'>
  files!: EntityTable<OutboxFiles, 'op_id'>

  constructor(name = OFFLINE_DB_NAME) {
    super(name)
    this.version(1).stores({
      outbox: 'op_id, user_id, [user_id+status], target_id',
      cache: 'key, user_id',
    })
    // Módulo 4b: arquivos das fotos guardados até o envio.
    this.version(2).stores({ files: 'op_id' })
  }
}

export const db = new OfflineDb()


/** Portal do cliente: caminho sem fila nem cache local. */
export const isPortalPath = (path: string) => /^\/portal(\/|$)/.test(path)

/**
 * Já existe banco offline neste aparelho? Consulta sem criar o banco (abrir pelo Dexie o criaria).
 * Sem `indexedDB.databases()` (navegador antigo), devolve `unknown` para quem decide o que fazer.
 */
export async function offlineDbExists(): Promise<boolean | 'unknown'> {
  if (typeof indexedDB === 'undefined') return false
  if (typeof indexedDB.databases !== 'function') return 'unknown'
  try {
    return (await indexedDB.databases()).some((d) => d.name === OFFLINE_DB_NAME)
  } catch {
    return 'unknown'
  }
}
