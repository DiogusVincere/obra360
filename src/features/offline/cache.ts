// Cache de leitura (ADR-0003): última versão vista de cada tela de campo, por usuário, para abrir sem rede.
import { isTabCondemned } from '@/services/pinnedUser'
import { db } from './db'
import { classifyFailure } from './errors'
import { readOnlyIdentity, readOnlyOffline } from './readOnlyMode'

/** Cache de leitura vale 30 dias; depois disso a tela pede conexão (minimização de dados no aparelho). */
import { noteCacheLoaded } from './lazy'
import { CACHE_READ_TIMEOUT_MS, CACHE_TTL_MS, cacheUntrusted } from './rawDb'

export { CACHE_READ_TIMEOUT_MS, CACHE_TTL_MS }

/** Sem cópia deste dado no aparelho (modo só leitura). O nome faz `classifyFailure` tratá-lo como falta de rede. */
export class NoLocalCopyError extends Error {
  constructor() {
    super('Sem cópia neste aparelho. Conecte-se e entre de novo para carregar.')
    this.name = 'NetworkError'
  }
}

export type Cached<T> = { value: T; fromCache: boolean; savedAt: string | null }

// Época do cache: sobe a cada limpeza (logout, troca de conta, sessão encerrada). Resposta de
// leitura iniciada numa época anterior não grava cópia: dado de quem saiu não volta para o aparelho.
let cacheEpoch = 0
export const currentCacheEpoch = () => cacheEpoch
export function bumpCacheEpoch() {
  cacheEpoch++
  // Leituras em curso da época que acabou: cancela (não gravam nada e não ficam penduradas).
  for (const r of running.values()) r.controller.abort()
  running.clear()
}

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
  /**
   * A tela já recebeu a cópia e a resposta do servidor chegou depois: o próprio resultado devolvido passa a ter o valor
   * novo (`fromCache: false`) e a tela é avisada para mostrá-lo. Vale mesmo se ela ainda esperava outra leitura.
   */
  onLateValue?: () => void
  /** Cancelamento por quem chama (tela desmontada, leitura substituída). */
  signal?: AbortSignal
}

const offlineError = () => Object.assign(new Error('Sem conexão'), { status: 0 })

// Última leitura de cada cópia (latest-wins): resposta de uma leitura mais antiga não sobrescreve a de uma mais nova.
let sequence = 0
const latest = new Map<string, number>()
// Última leitura que o servidor atendeu: recusa de uma leitura anterior a ela não vale mais. Recusa com a leitura nova
// ainda sem resposta vale: a permissão pode ter sido revogada.
const answered = new Map<string, number>()
// Obras cujas cópias saíram por perda de acesso (valor: o número da consulta). Leitura ou envio iniciado antes dela não
// grava a cópia de volta; o que começa depois já passou pelo servidor com o acesso atual.
const dropped = new Map<string, number>()
/** Número de ordem de uma leitura, de um envio ou da consulta de acesso. */
export const nextSequence = () => ++sequence
/** Obra da chave: <usuário>:<tipo>:<empresa>:<obra>[:<data>] ou <usuário>:rdo:services:<empresa>:<obra>. */
const projectOf = (key: string) => {
  const k = key.split(':')
  return k[2] === 'services' ? k[4] : k[3]
}
export const droppedSince = (key: string, id: number) => (dropped.get(`${key.split(':')[0]}:${projectOf(key)}`) ?? 0) > id
type Running = { controller: AbortController; userId: string | null; invalid: boolean }
const running = new Map<number, Running>()

async function readCopy<T>(userId: string, key: string, unpack: (v: unknown) => T): Promise<Cached<T> | null> {
  // Limpeza que falhou (logout que não conseguiu apagar o cache): a cópia não é confiável até ser limpa. Limpeza só
  // em andamento (login, logout) não conta: a cópia do usuário atual vale.
  if (cacheUntrusted()) return null
  const hit = await db.cache.get(`${userId}:${key}`)
  if (!hit || hit.user_id !== userId || Date.now() - Date.parse(hit.saved_at) > CACHE_TTL_MS) return null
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
  { force = false, timeoutMs = CACHE_READ_TIMEOUT_MS, onLateRefusal, onLateValue, signal }: CachedReadOptions = {}): Promise<Cached<T>> {
  // Modo só leitura (sem rede e login vencido): não toca a rede (o supabase-js seguraria a chamada pela renovação da
  // sessão); só o dono congelado lê a cópia dele, ou sabe com clareza que não há cópia. Troca de dono no meio recusa.
  if (readOnlyOffline.value && userId) {
    const copy = readOnlyIdentity.value?.uid === userId ? await readCopy(userId, key, unpack) : null
    if (!copy || readOnlyIdentity.value?.uid !== userId) throw new NoLocalCopyError()
    return copy
  }
  const fullKey = `${userId}:${key}`
  const id = ++sequence
  const outdated = () => (answered.get(fullKey) ?? 0) > id
  const dropCopy = () => (userId && !outdated() ? db.cache.delete(fullKey).catch(() => undefined) : Promise.resolve())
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
  if (userId) latest.set(fullKey, id)
  const controller = new AbortController()
  const read: Running = { controller, userId, invalid: false }
  running.set(id, read)
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) abort()
  const limit = setTimeout(abort, BACKGROUND_READ_LIMIT_MS)
  // Aba encerrada (saída ou troca de conta): a leitura que começa depois da limpeza não devolve a cópia ao aparelho.
  const current = () => !isTabCondemned() && !readOnlyOffline.value && epoch === cacheEpoch && !read.invalid && (!userId || latest.get(fullKey) === id)
  // Pela fila de microtarefas: um erro síncrono do fetcher vira rejeição e passa pela mesma regra (rede x recusa).
  const live = Promise.resolve().then(() => fetcher(controller.signal)).then(async (value) => {
    answered.set(fullKey, Math.max(id, answered.get(fullKey) ?? 0))
    // A cópia é conveniência: aparelho sem espaço não derruba a leitura que o servidor atendeu.
    if (userId && current() && !droppedSince(fullKey, id)) {
      await db.cache.put({ key: fullKey, user_id: userId, value: pack(value), saved_at: new Date().toISOString() }).catch(() => undefined)
    }
    return { value, fromCache: false, savedAt: null } as Cached<T>
  })
  // A leitura pendurada pode terminar (ou falhar) depois que a tela já usou a cópia: não vira rejeição solta.
  live.catch(() => undefined).finally(() => {
    clearTimeout(limit)
    running.delete(id)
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
    live.then((fresh) => {
      if (!current()) return
      Object.assign(copy, fresh)
      // Próxima tarefa: quem chamou já recebeu a cópia.
      if (onLateValue) setTimeout(onLateValue, 0)
    }, async (err: unknown) => {
      if (classifyFailure(err) === 'network' || epoch !== cacheEpoch || outdated()) return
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

export type SavedProject = { orgId: string; projectId: string; name: string; rdoSavedAt: string | null; wbsSavedAt: string | null }

/**
 * Obras que abrem sem rede neste aparelho, montadas a partir das cópias do RDO e da EAP (nada novo é guardado). Cada
 * data só vem se aquela tela abre: RDO com pessoa da equipe; EAP com acesso e árvore. Cópia que diz que a obra não foi
 * encontrada tira a obra da lista. Validade, dono e limpeza que falhou: regras do readCopy.
 */
export async function listSavedProjects(userId: string): Promise<SavedProject[]> {
  const keys = await db.cache.where('user_id').equals(userId).primaryKeys()
  // <usuário>:<tipo>:<empresa>:<obra>: as chaves do dia e da lista de serviços do RDO têm um trecho a mais.
  const ids = new Set(keys.map((k) => k.split(':')).filter((k) => k.length === 4 && (k[1] === 'rdo' || k[1] === 'wbs-access'))
    .map((k) => `${k[2]}:${k[3]}`))
  const found = await Promise.all([...ids].map(async (id): Promise<SavedProject | null> => {
    try {
      const [rdo, access, tree] = await Promise.all([
        readCopy(userId, `rdo:${id}`, (v) => v as [{ name: string } | null, { staff: boolean }]),
        readCopy(userId, `wbs-access:${id}`, (v) => v as { found: boolean; name: string }),
        readCopy(userId, `wbs-tree:${id}`, () => null),
      ])
      if ((rdo && !rdo.value[0]) || (access && !access.value.found)) return null
      const rdoSavedAt = rdo?.value[1].staff ? rdo.savedAt : null
      const wbsSavedAt = access && tree ? tree.savedAt : null
      if (!rdoSavedAt && !wbsSavedAt) return null
      const [orgId = '', projectId = ''] = id.split(':')
      return { orgId, projectId, name: rdo?.value[0]?.name ?? access?.value.name ?? '', rdoSavedAt, wbsSavedAt }
    } catch { return null } // cópia ilegível: some só esta obra
  }))
  return found.filter((p) => p !== null).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

/**
 * Perda de acesso (saiu da obra ou da empresa, virou cliente, empresa suspensa): a RLS não recusa, só deixa de devolver a
 * obra. Pergunta ao servidor quais das obras com cópia ainda abrem e apaga todas as cópias das outras. Na dúvida (erro,
 * outra conta, limpeza no meio) não apaga. A fila de envios não muda, nem as leituras das outras obras.
 */
export async function dropLostProjects(userId: string, readable: (ids: string[]) => Promise<string[]>, sameUser: () => boolean) {
  const asked = ++sequence
  const askedAt = Date.now()
  const epoch = cacheEpoch
  const mine = () => db.cache.where('user_id').equals(userId)
  const ids = [...new Set((await mine().primaryKeys()).map(projectOf))].filter((id) => id !== undefined)
  // Lotes: resposta cortada pelo limite de linhas do servidor pareceria perda de acesso.
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100)
    const kept = await readable(batch).catch(() => null)
    if (!sameUser() || isTabCondemned() || readOnlyOffline.value || epoch !== cacheEpoch) return
    const lost = kept ? batch.filter((id) => !kept.includes(id)) : []
    if (!lost.length) continue
    for (const id of lost) dropped.set(`${userId}:${id}`, asked)
    // Cópia gravada por uma leitura que começou depois da pergunta já passou pelo servidor: fica.
    const newer = (key: string, savedAt: string) => {
      const id = answered.get(key)
      return id === undefined ? Date.parse(savedAt) > askedAt : id > asked
    }
    await mine().filter((c) => lost.includes(projectOf(c.key) ?? '') && !newer(c.key, c.saved_at)).delete()
  }
}

/** No login: cache de outra pessoa e cache vencido saem do aparelho. */
export async function pruneCache(currentUserId: string, now = Date.now()) {
  // Sem subir a época: as leituras do usuário atual (a 1ª tela, ao abrir o app) seguem valendo. Só as de outra
  // pessoa (troca de conta) são canceladas e não gravam cópia.
  for (const [id, r] of running) {
    if (r.userId === currentUserId) continue
    r.invalid = true
    r.controller.abort()
    running.delete(id)
  }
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

// Limpezas de sessão (lazy.ts) passam por aqui quando este módulo já está na aba: só ele cancela as leituras em curso.
noteCacheLoaded()
