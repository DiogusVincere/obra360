// Fila de envios (ADR-0003): toda escrita de campo é salva no aparelho e enviada em ordem de criação.
// Disparo: abertura do app, volta ao primeiro plano, evento "online", login e espera crescente (máx. 5 min).
// Sem Background Sync: com o app fechado nada é enviado; a fila sobrevive em IndexedDB.
import { reactive } from 'vue'
import { uuidv7 } from '@/shared/lib/uuid'
import { db, type OutboxFiles, type OutboxOp } from './db'
import { errorMessage } from '@/shared/lib/errors'
import { backoffMs, classifyFailure } from './errors'
import { noteSyncLoaded } from './lazy'

export type Handler = (payload: unknown, op: OutboxOp, isCurrent: () => Promise<boolean>) => Promise<void>
export type SubmitResult = 'sent' | 'queued'
export type NewOp = Pick<OutboxOp, 'type' | 'payload' | 'org_id' | 'label'> &
  Partial<Pick<OutboxOp, 'project_id' | 'target_id' | 'op_id'>>

export const STALE_MS = 24 * 60 * 60_000

const handlers = new Map<string, Handler>()
const rejections = new Map<string, unknown>()
let currentUser: () => Promise<string | null> = async () => null
let sessionVersion = 0
let running: Promise<void> | null = null
let timer: ReturnType<typeof setTimeout> | null = null

/** Estado em memória para a tela; a lista de pendências vem do IndexedDB (useOutbox). */
export const syncState = reactive({
  sending: false, sessionExpired: false, lastSentAt: 0, sentCount: 0,
  /** Tipo e item do último envio confirmado (a tela só recarrega o que mudou). */
  lastSent: null as { type: string; target_id: string | null } | null,
  /** O navegador pode apagar o armazenamento local (ex.: Safari após dias sem uso). */
  persistDenied: false,
})

/** Tipos independentes (ex.: foto): não seguram nem são seguros por envio com erro do mesmo item. */
const unordered = new Set<string>()

export function registerHandler(type: string, handler: Handler, options: { ordered?: boolean } = {}) {
  handlers.set(type, handler)
  if (options.ordered === false) unordered.add(type)
  else unordered.delete(type)
}

export function setUserProvider(provider: () => Promise<string | null>) {
  currentUser = provider
}

export type FilesInput = OutboxFiles['files']

export async function enqueue(input: NewOp, userId: string, now = Date.now(), files?: FilesInput): Promise<OutboxOp> {
  const op: OutboxOp = {
    op_id: input.op_id ?? uuidv7(now),
    type: input.type,
    payload: input.payload,
    user_id: userId,
    org_id: input.org_id,
    project_id: input.project_id ?? null,
    label: input.label,
    target_id: input.target_id ?? null,
    created_at_device: new Date(now).toISOString(),
    attempts: 0,
    status: 'pending',
    next_attempt_at: 0,
    last_error: null,
  }
  // Operação e arquivos entram juntos: nunca fica envio sem foto nem foto sem envio.
  await db.transaction('rw', db.outbox, db.files, async () => {
    await db.outbox.add(op)
    if (files) await db.files.put({ op_id: op.op_id, files })
  })
  return op
}

/** Tira a operação da fila com os arquivos dela. */
async function removeOp(opId: string) {
  await db.transaction('rw', db.outbox, db.files, async () => {
    await db.outbox.delete(opId)
    await db.files.delete(opId)
  })
}

/**
 * Salva no aparelho e tenta enviar na hora. "sent": o servidor aplicou. "queued": fica na fila (sem rede ou
 * sessão expirada). Recusa do servidor com o usuário presente: o erro sobe para a tela e, por padrão, a operação sai da fila.
 */
export async function submit(input: NewOp, files?: FilesInput, options: {
  save?: typeof enqueue
  keepRejected?: boolean
} = {}): Promise<SubmitResult> {
  const userId = await currentUser()
  if (!userId) throw new Error('Entre novamente para salvar.')
  const op = await (options.save ?? enqueue)(input, userId, Date.now(), files)
  await flush({ force: true })
  const after = await db.outbox.get(op.op_id)
  if (!after) return 'sent'
  if (after.status === 'error') {
    const err = rejections.get(op.op_id) ?? new Error(after.last_error ?? 'Envio recusado.')
    rejections.delete(op.op_id)
    if (!options.keepRejected) await removeOp(op.op_id)
    throw err
  }
  return 'queued'
}

/** Envia a fila do usuário atual em ordem. force ignora a espera da tentativa anterior (ação do usuário). */
export function flush(options: { force?: boolean } = {}): Promise<void> {
  if (running) return running.then(() => (options.force ? flush(options) : undefined))
  running = drain(!!options.force).finally(() => { running = null; syncState.sending = false })
  return running
}

async function drain(force: boolean) {
  const userId = await currentUser()
  if (!userId) return
  syncState.sessionExpired = false
  for (;;) {
    const op = await nextOp(userId)
    if (!op) return
    if (!force && op.next_attempt_at > Date.now()) { schedule(op.next_attempt_at - Date.now()); return }
    // Troca de usuário no meio do envio: nada sai com a sessão de outra pessoa.
    const version = sessionVersion
    const isCurrent = async () => (await currentUser()) === op.user_id && sessionVersion === version
    if (!await isCurrent()) return
    const handler = handlers.get(op.type)
    if (!handler) {
      await db.outbox.update(op.op_id, { status: 'error', last_error: 'Envio não reconhecido por esta versão do app.' })
      continue
    }
    syncState.sending = true
    try {
      await handler(op.payload, op, isCurrent)
      await removeOp(op.op_id)
      rejections.delete(op.op_id)
      syncState.lastSentAt = Date.now()
      syncState.lastSent = { type: op.type, target_id: op.target_id ?? null }
      syncState.sentCount++
    } catch (err) {
      const kind = classifyFailure(err)
      if (kind === 'rejected') {
        rejections.set(op.op_id, err)
        await db.outbox.update(op.op_id, { status: 'error', attempts: op.attempts + 1, last_error: messageOf(err) })
        continue
      }
      if (kind === 'session') {
        // Sessão expirada: a fila fica intacta até o novo login.
        syncState.sessionExpired = true
        return
      }
      const attempts = op.attempts + 1
      const wait = backoffMs(attempts)
      await db.outbox.update(op.op_id, { attempts, next_attempt_at: Date.now() + wait, last_error: messageOf(err) })
      schedule(wait)
      return
    }
  }
}

/**
 * Próximo envio na ordem de criação. Envio recusado segura os seguintes do mesmo item (target_id) até o usuário
 * tentar de novo ou descartar: aplicar 80% antes de 60% transformaria o 60% em redução sem justificativa.
 */
async function nextOp(userId: string): Promise<OutboxOp | undefined> {
  const firstError = new Map<string, string>()
  for (const e of await db.outbox.where('[user_id+status]').equals([userId, 'error']).toArray()) {
    if (!e.target_id || unordered.has(e.type)) continue
    const prev = firstError.get(e.target_id)
    if (!prev || e.op_id < prev) firstError.set(e.target_id, e.op_id)
  }
  return db.outbox.where('[user_id+status]').equals([userId, 'pending']).filter((o) => {
    const blocker = o.target_id && !unordered.has(o.type) ? firstError.get(o.target_id) : undefined
    return !blocker || o.op_id < blocker
  }).first()
}

function schedule(ms: number) {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { timer = null; void flush() }, Math.max(ms, 0))
}

// Só a mensagem tratada vai para o aparelho e para a tela, nunca detalhes crus do banco.
function messageOf(err: unknown): string {
  return errorMessage(err).slice(0, 300)
}

/** "Tentar de novo" de um envio com erro: volta para a fila na mesma posição (mesmo op_id). */
export async function retry(opId: string) {
  await db.outbox.update(opId, { status: 'pending', next_attempt_at: 0 })
  await flush({ force: true })
}

/** Descartar um envio recusado pelo servidor (decisão do usuário; nada foi gravado no servidor). */
export async function discard(opId: string) {
  rejections.delete(opId)
  await db.transaction('rw', db.outbox, db.files, async () => {
    if ((await db.outbox.get(opId))?.status === 'error') {
      await db.outbox.delete(opId)
      await db.files.delete(opId)
    }
  })
  // Envios do mesmo item que esperavam a decisão seguem agora.
  await flush({ force: true })
}

/** Ao sair: o estado de envio da sessão anterior não aparece para quem entrar no aparelho. */
export function resetSyncState() {
  sessionVersion++
  rejections.clear()
  Object.assign(syncState, { sending: false, sessionExpired: false, lastSentAt: 0, sentCount: 0, lastSent: null })
}

let started = false
/** Liga os gatilhos de envio. Chamado uma vez na abertura do app. */
export function startSync() {
  if (started || typeof window === 'undefined') return
  started = true
  void navigator.storage?.persist?.()
    .then((granted) => { syncState.persistDenied = !granted })
    .catch(() => undefined)
  window.addEventListener('online', () => void flush({ force: true }))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void flush({ force: true })
  })
  void flush({ force: true })
}

/** Somente para testes. */
export function resetSyncForTests() {
  handlers.clear()
  unordered.clear()
  rejections.clear()
  if (timer) clearTimeout(timer)
  timer = null
  running = null
  started = false
  Object.assign(syncState, { sending: false, sessionExpired: false, lastSentAt: 0, sentCount: 0, lastSent: null, persistDenied: false })
}

// Eventos de sessão (main.ts) chegam à fila mesmo quando ela foi carregada fora do boot (lazy.ts).
noteSyncLoaded({ flush, resetSyncState })
