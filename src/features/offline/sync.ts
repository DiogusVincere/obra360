// Fila de envios (ADR-0003): toda escrita de campo é salva no aparelho e enviada em ordem de criação.
// Disparo: abertura do app, volta ao primeiro plano, evento "online", login e espera crescente (máx. 5 min).
// Sem Background Sync: com o app fechado nada é enviado; a fila sobrevive em IndexedDB.
import { reactive } from 'vue'
import { uuidv7 } from '@/shared/lib/uuid'
import { db, type OutboxFiles, type OutboxOp } from './db'
import { errorMessage } from '@/shared/lib/errors'
import { backoffMs, classifyFailure } from './errors'
import { noteSyncLoaded } from './lazy'
import { expectedUser, isTabCondemned, pinUser, setExpectedUser } from '@/services/pinnedUser'
import { assertWritable, writesBlocked } from './readOnlyMode'

/** `signal` é cancelado quando o envio passa do limite: cada requisição do handler precisa levá-lo. */
export type Handler = (payload: unknown, op: OutboxOp, isCurrent: () => Promise<boolean>, signal: AbortSignal) => Promise<void>
type TimeLimit = (op: OutboxOp) => number | Promise<number>
export type SubmitResult = 'sent' | 'queued'
export type NewOp = Pick<OutboxOp, 'type' | 'payload' | 'org_id' | 'label'> &
  Partial<Pick<OutboxOp, 'project_id' | 'target_id' | 'op_id'>>

export const STALE_MS = 24 * 60 * 60_000
/** Quanto o submit espera a sessão responder (numa aba com dono) antes de guardar o envio com o dono da aba. */
export const SESSION_WAIT = { ms: 2000 }
/** Limite de um envio comum (RPC). Passou disso, a requisição é cancelada e o item fica na fila. */
export const RPC_TIMEOUT_MS = 30_000
const SLOW_MESSAGE = 'O envio demorou demais. Ele fica neste aparelho e será tentado de novo.'

const handlers = new Map<string, Handler>()
const timeLimits = new Map<string, TimeLimit>()
const rejections = new Map<string, unknown>()
const notStarted = async () => null
let currentUser: () => Promise<string | null> = notStarted
let sessionVersion = 0
/** Identidade da aba mudou (outra pessoa entrou ou a sessão acabou): nada novo entra na fila até recarregar. */
let frozen = false
let running: Promise<void> | null = null
let timer: ReturnType<typeof setTimeout> | null = null
/** Tentativas seguidas de enviar sem sessão respondendo (define a espera da próxima). */
let sessionRetries = 0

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

export function registerHandler(type: string, handler: Handler, options: { ordered?: boolean; timeoutMs?: TimeLimit } = {}) {
  handlers.set(type, handler)
  if (options.timeoutMs) timeLimits.set(type, options.timeoutMs)
  else timeLimits.delete(type)
  if (options.ordered === false) unordered.add(type)
  else unordered.delete(type)
}

export function setUserProvider(provider: () => Promise<string | null>) {
  currentUser = provider
}

export type FilesInput = OutboxFiles['files']

/** Recusa gravar em nome de quem não é o dono da aba (a tela de A não grava item de B, mesmo antes do evento de troca). */
function assertTabOwner(userId: string) {
  const owner = expectedUser()
  if (frozen || (owner && owner !== userId)) throw new Error('Sua sessão mudou. Entre novamente para salvar.')
}

export async function enqueue(input: NewOp, userId: string, now = Date.now(), files?: FilesInput): Promise<OutboxOp> {
  assertWritable()
  assertTabOwner(userId)
  return enqueueAs(input, userId, now, files)
}

/**
 * Grava em nome de `userId` sem conferir a aba: só para guardar, sob o dono original, o que a tela dele ainda tinha
 * fora da fila quando a aba perdeu a identidade (nunca em nome de quem acabou de entrar).
 */
export async function enqueueAs(input: NewOp, userId: string, now = Date.now(), files?: FilesInput,
  /** Estado inicial diferente de "pendente": gravado junto com o item, sem uma janela em que outra aba o enviaria. */
  state?: Pick<OutboxOp, 'status' | 'last_error'>): Promise<OutboxOp> {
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
    status: state?.status ?? 'pending',
    next_attempt_at: 0,
    last_error: state?.last_error ?? null,
  }
  // Operação e arquivos entram juntos: nunca fica envio sem foto nem foto sem envio.
  await db.transaction('rw', db.outbox, db.files, async () => {
    if (!input.op_id) {
      // A fila anda na ordem do op_id: com o relógio voltando (acerto da hora), o novo ainda vai depois do último.
      const last = (await db.outbox.where('user_id').equals(userId).last())?.op_id
      const lastMs = last ? parseInt(last.replace(/-/g, '').slice(0, 12), 16) : 0
      if (last && op.op_id <= last) op.op_id = uuidv7(lastMs + 1)
    }
    await db.outbox.add(op)
    if (files) await db.files.put({ op_id: op.op_id, files })
  })
  return op
}

/**
 * Remove só se a operação ainda está pendente, relendo o status na mesma transação. Outra aba pode ter marcado erro
 * (ou já enviado e removido) enquanto este envio rodava: erro nunca é apagado como se fosse "enviado".
 */
async function removeIfPending(opId: string): Promise<boolean> {
  return db.transaction('rw', db.outbox, db.files, async () => {
    if ((await db.outbox.get(opId))?.status !== 'pending') return false
    await db.outbox.delete(opId)
    await db.files.delete(opId)
    return true
  })
}

/** Marca erro só se a operação ainda está pendente (a outra aba pode tê-la enviado e removido). */
async function markError(op: OutboxOp, message: string) {
  await db.transaction('rw', db.outbox, async () => {
    if ((await db.outbox.get(op.op_id))?.status === 'pending') {
      await db.outbox.update(op.op_id, { status: 'error', attempts: op.attempts + 1, last_error: message })
    }
  })
}

/** Cobre o ciclo de envio entre abas (Web Locks): duas abas nunca enviam a fila ao mesmo tempo. Sem a API, só a trava da aba. */
export const FLUSH_LOCK = 'obra360-outbox-flush'
function withFlushLock(fn: () => Promise<void>): Promise<void> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (!locks?.request) return fn()
  // ifAvailable: se outra aba já está enviando, esta sai (sem esperar por rede lenta nem prender o lock de ninguém)
  // e confere de novo em instantes, para não deixar item novo parado.
  return locks.request(FLUSH_LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) { schedule(RETRY_BUSY_MS); return }
    await fn()
  }) as Promise<void>
}
const RETRY_BUSY_MS = 3000

/**
 * Salva no aparelho e tenta enviar na hora. "sent": o servidor aplicou. "queued": fica na fila (sem rede ou
 * sessão expirada). Recusa do servidor com o usuário presente: o erro sobe para a tela e, por padrão, a operação sai da fila.
 */
export async function submit(input: NewOp, files?: FilesInput, options: {
  save?: typeof enqueue
  /** Guardar o recusado na fila, como erro. Função: decidida na hora da recusa (ex.: a tela já fechou). */
  keepRejected?: boolean | (() => boolean)
} = {}): Promise<SubmitResult> {
  assertWritable()
  if (frozen) throw new Error('Sua sessão mudou. Entre novamente para salvar.')
  // A tela abriu sem a fila (boot.ts não baixou): a sessão está boa; quem falta é o código, que lazy.ts tenta de novo.
  if (currentUser === notStarted) throw new Error('O envio ainda não carregou. Confira a internet e tente salvar de novo.')
  // Token vencido e a renovação sem rede: a sessão não acabou, só não responde (o supabase-js repete a renovação por uns
  // 30 s). A foto da câmera não pode ficar só na memória esse tempo: numa aba com dono, a espera pela sessão tem limite
  // curto e, passado ele (ou com resposta nula), a foto é guardada com o dono da aba. Só sai (drain) quando a sessão do
  // mesmo dono voltar. Resposta a tempo de outra pessoa continua recusada. Depois de Sair, sem dono conhecido (aba que
  // nunca entrou) ou com a aba condenada, a resposta da sessão decide e nada é guardado sem ela.
  const owner = expectedUser()
  let userId: string | null
  let unconfirmed = false
  if (owner && !isTabCondemned()) {
    let wait: ReturnType<typeof setTimeout> | undefined
    const answer = await Promise.race([currentUser(), new Promise<'slow'>((resolve) => {
      wait = setTimeout(() => resolve('slow'), SESSION_WAIT.ms)
    })]).finally(() => clearTimeout(wait))
    if (answer === 'slow') { userId = owner; unconfirmed = true }
    else if (answer) userId = answer
    else { userId = owner; unconfirmed = true; syncState.sessionExpired = true }
  } else {
    userId = await currentUser()
    if (!userId) throw new Error('Entre novamente para salvar.')
  }
  assertTabOwner(userId)
  const op = await (options.save ?? enqueue)(input, userId, Date.now(), files)
  // Sessão sem confirmação: não espera o envio (o flush esperaria a sessão de novo). Fica pendente, e o drain envia
  // sozinho quando a sessão do mesmo dono responder.
  if (unconfirmed) { void flush().catch(() => undefined); return 'queued' }
  let after: OutboxOp | undefined
  try {
    await flush({ force: true })
    after = await db.outbox.get(op.op_id)
  } catch {
    // Falha do aparelho depois de guardar (ex.: sem espaço): o registro está na fila e sai no próximo envio.
    return 'queued'
  }
  if (!after) return 'sent'
  if (after.status === 'error') {
    const err = rejections.get(op.op_id) ?? new Error(after.last_error ?? 'Envio recusado.')
    rejections.delete(op.op_id)
    // Só descarta se quem pediu ainda é quem está na sessão: numa troca de conta a operação fica guardada.
    const keep = typeof options.keepRejected === 'function' ? options.keepRejected() : options.keepRejected
    if (!keep && (await currentUser()) === userId) await removeIfError(op.op_id)
    throw err
  }
  return 'queued'
}

/** Envia a fila do usuário atual em ordem. force ignora a espera da tentativa anterior (ação do usuário). */
export function flush(options: { force?: boolean } = {}): Promise<void> {
  if (running) return running.then(() => (options.force ? flush(options) : undefined))
  running = withFlushLock(() => drain(!!options.force)).finally(() => { running = null; syncState.sending = false })
  return running
}

async function drain(force: boolean) {
  // Modo só leitura: a fila fica intacta (nada enviado, nada apagado) até a sessão voltar.
  if (frozen || writesBlocked.value) return
  const userId = await currentUser()
  if (!userId) {
    // Sessão que não responde (renovação sem rede) numa aba com dono e com envio guardado: tenta de novo com espera
    // crescente, para o envio sair sozinho quando a renovação voltar.
    const owner = expectedUser()
    if (owner && !isTabCondemned() && await db.outbox.where('[user_id+status]').equals([owner, 'pending']).count()) {
      // Teto de 30 s: o supabase-js repete a mesma falha de renovação por 60 s; depois disso o envio não deve esperar minutos.
      syncState.sessionExpired = true
      schedule(Math.min(backoffMs(sessionRetries++), 30_000))
    }
    return
  }
  sessionRetries = 0
  syncState.sessionExpired = false
  // Envio independente (foto) que falhou por rede nesta rodada, ou que espera a próxima tentativa, é pulado: não segura
  // o RDO nem o progresso que vêm depois. `wake` é quando o primeiro deles pode voltar.
  const skipped = new Set<string>()
  // Primeira foto que falhou por rede: as outras fotos desta rodada nem são tentadas (a rede é a mesma; cada tentativa pode
  // levar minutos) e voltam na próxima, junto com ela.
  let uploadsDown = false
  let wake = Infinity
  const later = (at: number) => { wake = Math.min(wake, at) }
  for (;;) {
    const op = await nextOp(userId, skipped, force, later, uploadsDown)
    if (!op) { if (wake < Infinity) schedule(wake - Date.now()); return }
    if (!force && op.next_attempt_at > Date.now()) { later(op.next_attempt_at); schedule(wake - Date.now()); return }
    // Troca de usuário no meio do envio: nada sai com a sessão de outra pessoa.
    const version = sessionVersion
    // O dono da aba também precisa ser o dono do envio: B entrando em outra aba não vira o dono desta.
    const isCurrent = async () => (await currentUser()) === op.user_id && sessionVersion === version
      && (!expectedUser() || expectedUser() === op.user_id)
    if (!await isCurrent()) return
    const handler = handlers.get(op.type)
    if (!handler) {
      await db.outbox.update(op.op_id, { status: 'error', last_error: 'Envio não reconhecido por esta versão do app.' })
      continue
    }
    syncState.sending = true
    pinUser(op.user_id)
    const controller = new AbortController()
    let clock: ReturnType<typeof setTimeout> | undefined
    try {
      const limit = await (timeLimits.get(op.type)?.(op) ?? RPC_TIMEOUT_MS)
      // Cancela a requisição de verdade (signal) e, se algo não o levar (sessão, IndexedDB), não prende a fila.
      const expired = new Promise<never>((_, reject) => {
        clock = setTimeout(() => {
          const reason = new DOMException(SLOW_MESSAGE, 'TimeoutError')
          controller.abort(reason)
          reject(reason)
        }, limit)
      })
      await Promise.race([handler(op.payload, op, isCurrent, controller.signal), expired])
      // Handler que só retorna depois de ver a sessão mudar não enviou nada: não tira da fila.
      if (!await isCurrent()) return
      // Relê o status antes de tirar da fila: se outra aba marcou erro, o item fica para o usuário decidir.
      // Falha do aparelho ao tirar (sem espaço) não é recusa do servidor: fica pendente; o reenvio é idempotente pelo op_id.
      const removed = await removeIfPending(op.op_id).catch(() => null)
      // Espera o teto (5 min): attempts não é gravado aqui, e 2 s repetiria o envio (até upload de foto) sem parar.
      // Ação da pessoa ou volta da rede continuam enviando antes.
      if (removed === null) { schedule(backoffMs(Infinity)); return }
      if (removed) {
        syncState.lastSentAt = Date.now()
        syncState.lastSent = { type: op.type, target_id: op.target_id ?? null }
        syncState.sentCount++
      }
      rejections.delete(op.op_id)
    } catch (err) {
      // A sessão mudou no meio do envio: qualquer falha pode ser da corrida (ex.: 403 com o token de outra pessoa).
      // Nada é marcado nem apagado; a operação segue pendente para o dono, no próximo login dele.
      if (!await isCurrent()) return
      const slow = controller.signal.aborted
      const kind = slow ? 'network' : classifyFailure(err)
      if (kind === 'rejected') {
        rejections.set(op.op_id, err)
        await markError(op, messageOf(err))
        continue
      }
      if (kind === 'session') {
        // Sessão expirada: a fila fica intacta até o novo login.
        syncState.sessionExpired = true
        return
      }
      const attempts = op.attempts + 1
      const wait = backoffMs(attempts)
      await db.outbox.update(op.op_id, { attempts, next_attempt_at: Date.now() + wait, last_error: slow ? SLOW_MESSAGE : messageOf(err) })
      later(Date.now() + wait)
      if (unordered.has(op.type)) { skipped.add(op.op_id); uploadsDown = true; continue }
      schedule(wake - Date.now())
      return
    } finally {
      clearTimeout(clock)
      pinUser(null)
    }
  }
}

/**
 * Próximo envio na ordem de criação. Envio recusado segura os seguintes do mesmo item (target_id) até o usuário
 * tentar de novo ou descartar: aplicar 80% antes de 60% transformaria o 60% em redução sem justificativa.
 */
async function nextOp(userId: string, skipped: Set<string>, force: boolean, later: (at: number) => void,
  uploadsDown: boolean): Promise<OutboxOp | undefined> {
  const firstError = new Map<string, string>()
  for (const e of await db.outbox.where('[user_id+status]').equals([userId, 'error']).toArray()) {
    if (!e.target_id || unordered.has(e.type)) continue
    const prev = firstError.get(e.target_id)
    if (!prev || e.op_id < prev) firstError.set(e.target_id, e.op_id)
  }
  const now = Date.now()
  return db.outbox.where('[user_id+status]').equals([userId, 'pending']).filter((o) => {
    if (skipped.has(o.op_id) || (uploadsDown && unordered.has(o.type))) return false
    // Envio independente esperando a próxima tentativa: o que vem depois segue; ele volta quando chegar a hora.
    if (unordered.has(o.type) && !force && o.next_attempt_at > now) { later(o.next_attempt_at); return false }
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
  assertWritable()
  if (frozen) return
  // Dono e status conferidos na mesma transação: uma ação da tela antiga não mexe em item de outra pessoa.
  const owner = expectedUser()
  const changed = await db.transaction('rw', db.outbox, async () => {
    const op = await db.outbox.get(opId)
    if (!op || op.status !== 'error' || (owner && op.user_id !== owner)) return false
    await db.outbox.update(opId, { status: 'pending', next_attempt_at: 0 })
    return true
  })
  if (changed) await flush({ force: true })
}

/** Descartar um envio recusado pelo servidor (decisão do usuário; nada foi gravado no servidor). */
export async function discard(opId: string) {
  assertWritable()
  if (frozen) return
  const owner = expectedUser()
  await db.transaction('rw', db.outbox, db.files, async () => {
    const op = await db.outbox.get(opId)
    if (op?.status === 'error' && (!owner || op.user_id === owner)) {
      rejections.delete(opId)
      await db.outbox.delete(opId)
      await db.files.delete(opId)
    }
  })
  // Envios do mesmo item que esperavam a decisão seguem agora.
  await flush({ force: true })
}

async function removeIfError(opId: string) {
  await db.transaction('rw', db.outbox, db.files, async () => {
    if ((await db.outbox.get(opId))?.status === 'error') {
      await db.outbox.delete(opId)
      await db.files.delete(opId)
    }
  })
}

/** A identidade da aba mudou: bloqueia novas entradas na fila e cancela o envio em curso. Vale até recarregar a página. */
export function freezeSubmissions() {
  frozen = true
  sessionVersion++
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
  timeLimits.clear()
  unordered.clear()
  rejections.clear()
  if (timer) clearTimeout(timer)
  timer = null
  running = null
  started = false
  sessionRetries = 0
  SESSION_WAIT.ms = 2000
  frozen = false
  pinUser(null)
  setExpectedUser(null)
  Object.assign(syncState, { sending: false, sessionExpired: false, lastSentAt: 0, sentCount: 0, lastSent: null, persistDenied: false })
}

// Eventos de sessão (main.ts) chegam à fila mesmo quando ela foi carregada fora do boot (lazy.ts).
noteSyncLoaded({ flush, freezeSubmissions, resetSyncState })
