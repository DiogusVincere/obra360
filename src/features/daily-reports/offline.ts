import { db, type OutboxOp } from '@/features/offline/db'
import { CACHE_TTL_MS, droppedSince, nextSequence } from '@/features/offline/cache'
import { cacheUntrusted } from '@/features/offline/rawDb'
import { enqueueAs, registerHandler, submit, type Handler, type NewOp } from '@/features/offline/sync'
import { saveDraft, type DraftInput, type Workforce } from './api'

export const RDO_DRAFT_OP = 'daily_report.upsert_draft'
export const RDO_ENTRY_OP = 'daily_report_entry.create'
// Rascunho com serviços ou fotos: tipo próprio para uma aba do app antigo não enviá-lo sem as listas. A versão antiga
// não conhece o tipo, marca o envio como erro e o mantém na fila.
export const RDO_SIDES_OP = 'daily_report.upsert_draft_sides'

// chained: edição feita depois de o envio anterior já ter começado. A revisão não vem da tela: é a que este aparelho
// confirmou quando o envio anterior terminou, resolvida na hora de enviar (e então fixada junto com `started`).
type DraftPayload = DraftInput & { confirmedBase?: true; started?: true; chained?: true }

export function isRdoOp(op: OutboxOp) {
  return op.type === RDO_DRAFT_OP || op.type === RDO_ENTRY_OP || op.type === RDO_SIDES_OP
}

function conflict(message: string) {
  return Object.assign(new Error(message), { status: 409 })
}

export function confirmationKey(userId: string, orgId: string, projectId: string, date: string) {
  return `${userId}:rdo-confirmed:${orgId}:${projectId}:${date}`
}

export async function confirmedDraft(userId: string, orgId: string, projectId: string, date: string) {
  const hit = await db.cache.get(confirmationKey(userId, orgId, projectId, date))
  if (hit && !cacheUntrusted() && Date.now() - Date.parse(hit.saved_at) <= CACHE_TTL_MS) return hit.value as DraftInput
}

const addendumKey = (ownerId: string, reportId: string) => `obra360.rdoAddendum:${ownerId}:${reportId}`

/**
 * Texto de adendo ainda não enviado, guardado sob o dono (troca de conta/saída recarrega a página). Vazio apaga.
 * Com `id` (o identificador do envio), os dois vão juntos numa chave só, em JSON: gravar em duas poderia falhar na segunda
 * (cota) e o texto voltaria com outro identificador, duplicando o adendo. Sem `id`, fica só o texto, como nas versões antigas.
 */
export function keepAddendum(ownerId: string, reportId: string, text: string, id?: string) {
  try {
    if (text.trim()) localStorage.setItem(addendumKey(ownerId, reportId), id ? JSON.stringify({ text, id }) : text)
    else localStorage.removeItem(addendumKey(ownerId, reportId))
  } catch { /* armazenamento bloqueado: o aviso do navegador continua valendo fora da transição */ }
}

function readKept(ownerId: string, reportId: string): { text: string; id: string } {
  try {
    const raw = localStorage.getItem(addendumKey(ownerId, reportId)) ?? ''
    if (raw.startsWith('{')) {
      try {
        const value = JSON.parse(raw) as { text?: unknown; id?: unknown }
        if (typeof value.text === 'string') return { text: value.text, id: typeof value.id === 'string' ? value.id : '' }
      } catch { /* texto antigo que só começa com chave */ }
    }
    return { text: raw, id: '' }
  } catch { return { text: '', id: '' } }
}

/** Conteúdo do rascunho como o servidor o guarda: a confirmação grava os textos sem os espaços das pontas. */
function content(draft: DraftInput) {
  const text = (value?: string) => (value ?? '').trim()
  const rows = (list: Workforce[] = []) => list.map((entry) =>
    [entry.id, entry.role_name.replace(/^ +| +$/g, ''), entry.own_or_third, entry.quantity])
  return JSON.stringify([draft.morning, draft.afternoon, draft.workableMorning, draft.workableAfternoon, draft.noActivity,
    draft.workableMorning === false ? text(draft.morningNote) : '',
    draft.workableAfternoon === false ? text(draft.afternoonNote) : '',
    text(draft.materialsNote), text(draft.visitsNote), text(draft.occurrencesNote), text(draft.pendingNote),
    text(draft.nextDayPlan), rows(draft.workforce), rows(draft.equipment)])
}
const serviceList = (draft: DraftInput) =>
  JSON.stringify((draft.services ?? []).map((entry) => [entry.wbs_node_id, entry.note?.trim() || null]))

/** O que foi mandado (ou espera na fila) é o que a tela considera gravado? Na dúvida, não. */
function sameContent(sent: DraftInput, base: DraftInput) {
  // Listas que o envio não levou ficaram como estavam no servidor.
  return content(sent) === content(base) && (!sent.services || serviceList(sent) === serviceList(base))
    && (!sent.photos || JSON.stringify(sent.photos) === JSON.stringify(base.photos ?? []))
}

/**
 * Revisão sobre a qual a tela pode gravar. Depois de um envio feito pela fila ela fica com a revisão antiga; se o que este
 * aparelho confirmou é o que a tela considera gravado (`base`), vale a confirmada. Conteúdo diferente (outra aba) mantém a
 * antiga, e gravação de outra pessoa depois disso segue recusada pelo servidor.
 */
export async function ownRevision(userId: string, base: DraftInput): Promise<number> {
  const mine = await confirmedDraft(userId, base.orgId, base.projectId, base.date)
  return mine && mine.id === base.id && mine.revision > base.revision && sameContent(mine, base) ? mine.revision : base.revision
}

export const keptAddendum = (ownerId: string, reportId: string) => readKept(ownerId, reportId).text

export const keptAddendumId = (ownerId: string, reportId: string) => readKept(ownerId, reportId).id

export function registerRdoHandlers() {
  const save: Handler = async (_payload, op, isCurrent, signal) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw Object.assign(new Error('Sem conexão'), { status: 0 })
    }
    // Envio encadeado: a revisão é a que o envio anterior confirmou neste aparelho. Sem ela (cópia não gravada, outra
    // pessoa no RDO), não se chuta uma revisão: o envio vira erro com os dados guardados e a pessoa os recupera.
    const queued = (await db.outbox.get(op.op_id))?.payload as DraftPayload | undefined
    let chainedRevision: number | undefined
    if (queued?.chained && !queued.started) {
      const mine = await confirmedDraft(op.user_id, queued.orgId, queued.projectId, queued.date)
      if (!mine || mine.id !== queued.id) {
        throw conflict('A edição ficou guardada, mas a revisão do envio anterior não foi confirmada. Abra o RDO para conferir e salvar de novo.')
      }
      chainedRevision = mine.revision
    }
    const payload = await db.transaction('rw', db.outbox, async () => {
      const current = await db.outbox.get(op.op_id)
      if (current?.status !== 'pending') return
      const input = current.payload as DraftPayload
      if (!input.confirmedBase) {
        throw conflict('Este envio usa uma revisão antiga da fila. Abra o RDO para recuperar os dados locais.')
      }
      // A partir daqui o conteúdo (e a revisão) ficam fixos para reenvio com o mesmo op_id.
      if (input.started) return input
      const fixed = { ...input, ...(input.chained && chainedRevision !== undefined ? { revision: chainedRevision } : {}), started: true as const }
      await db.outbox.update(op.op_id, { payload: fixed })
      return fixed
    })
    if (!payload) return
    if (!await isCurrent()) throw Object.assign(new Error('Sessão alterada.'), { status: 401 })
    const sending = nextSequence()
    try {
      const revision = await saveDraft(payload, op.op_id, signal)
      if (!await isCurrent()) return
      const key = confirmationKey(op.user_id, payload.orgId, payload.projectId, payload.date)
      await db.transaction('rw', db.cache, async () => {
        // Acesso à obra perdido durante o envio: a cópia apagada não volta.
        if (droppedSince(key, sending)) return
        const previous = await db.cache.get(key)
        if (previous && (previous.value as DraftInput).revision >= revision) return
        const clean = (entries: Workforce[]) => entries.map((entry) =>
          ({ ...entry, role_name: entry.role_name.replace(/^ +| +$/g, '') }))
        const value: DraftInput = { ...payload, revision, workforce: clean(payload.workforce),
          morningNote: payload.morningNote.trim(), afternoonNote: payload.afternoonNote.trim() }
        // Campos novos só existem em envios novos; os antigos seguem sem eles.
        if (payload.equipment) value.equipment = clean(payload.equipment)
        for (const key of ['materialsNote', 'visitsNote', 'occurrencesNote', 'pendingNote', 'nextDayPlan'] as const) {
          const text = payload[key]
          if (text !== undefined) value[key] = text.trim()
        }
        await db.cache.put({ key, user_id: op.user_id, value, saved_at: new Date().toISOString() })
      // O servidor já gravou: sem a cópia (aparelho sem espaço), o envio sai da fila e a próxima gravação usa a revisão da tela.
      }).catch(() => {})
    } catch (error) {
      // A revisão obsoleta é um conflito de edição. Repetir a mesma base não resolve.
      if (error && typeof error === 'object' && 'code' in error && error.code === '40001') {
        throw conflict('O RDO mudou no servidor. Abra a revisão atual antes de editar.')
      }
      throw error
    }
  }
  registerHandler(RDO_DRAFT_OP, save)
  registerHandler(RDO_ENTRY_OP, save)
  registerHandler(RDO_SIDES_OP, save)
}

function draftOp(input: DraftInput, onlyNewEntries: boolean): NewOp {
  return {
    type: input.services || input.photos ? RDO_SIDES_OP : onlyNewEntries ? RDO_ENTRY_OP : RDO_DRAFT_OP,
    org_id: input.orgId, project_id: input.projectId, target_id: input.id,
    payload: { ...input, confirmedBase: true } satisfies DraftPayload,
    label: `RDO · ${input.date.split('-').reverse().join('/')}`,
  }
}

/**
 * `replaces`: envio recusado que a pessoa revisou; só sai da fila quando o novo entra. `base`: o que a tela considera
 * gravado; um envio pendente com outro conteúdo (outra aba) não é trocado.
 */
export function queueDraft(input: DraftInput, onlyNewEntries: boolean, replaces?: string, base?: DraftInput, recovered?: Recovered) {
  return submit(draftOp(input, onlyNewEntries), undefined,
    { save: (op, userId) => saveQueuedDraft(op, userId, replaces, base, recovered), keepRejected: true })
}

/** Envios encadeados cujo texto foi recuperado para a tela junto com o envio recusado: saem da fila quando o novo entra. */
export type Recovered = { ids: string[]; content: DraftInput }

const isChainedWaiting = (op: OutboxOp) => {
  const payload = op.payload as DraftPayload
  return op.status === 'pending' && !!payload.chained && !payload.started
}

/**
 * Edições encadeadas ainda na fila depois de `failed` (o envio recusado do mesmo RDO). Elas estão bloqueadas por ele e
 * guardam um texto mais novo que o dele.
 */
export function chainedAfter(ops: OutboxOp[], failed: OutboxOp) {
  const date = (failed.payload as DraftInput).date
  return ops.filter((op) => op.op_id > failed.op_id && isChainedWaiting(op)
    && op.org_id === failed.org_id && op.project_id === failed.project_id && (op.payload as DraftInput).date === date)
}

/** Aviso de "Descartar" de um envio recusado do RDO: diz o que acontece com a edição mais nova, se houver. */
export const discardQuestion = (withNewer: boolean) => withNewer
  ? 'Descartar os dados locais deste envio recusado do RDO? A edição mais nova, feita depois dele, continua guardada neste aparelho para você revisar.'
  : 'Descartar os dados locais deste envio do RDO?'

/** Guarda a edição ainda fora da fila sob o dono da tela, sem enviar (troca de conta obrigatória). Falha de conflito não derruba o reload. */
export async function persistDraftForOwner(ownerId: string, input: DraftInput, onlyNewEntries: boolean,
  replaces?: string, base?: DraftInput, recovered?: Recovered): Promise<boolean> {
  try {
    await saveQueuedDraft(draftOp(input, onlyNewEntries), ownerId, replaces, base, recovered)
    return true
  } catch {
    // Não coube na fila (há erro a resolver, ou outra aba mexeu): a edição não some. Fica guardada como dado local com
    // erro, que não é enviado sozinho e pode ser recuperado ao abrir o RDO.
    try {
      // Uma escrita só, já como erro: outra aba nunca vê esse item como pendente.
      await enqueueAs(draftOp(input, onlyNewEntries), ownerId, Date.now(), undefined, { status: 'error', last_error: KEPT_LOCAL_ERROR })
      return true
    } catch {
      return false
    }
  }
}

const KEPT_LOCAL_ERROR = 'A edição ficou guardada neste aparelho, mas não foi unida ao envio anterior. Revise antes de enviar.'

function saveQueuedDraft(input: NewOp, userId: string, replaces?: string, base?: DraftInput, recovered?: Recovered) {
  const draft = input.payload as DraftPayload
  return db.transaction('rw', db.outbox, db.files, async () => {
    let ops = await db.outbox.where('user_id').equals(userId)
      .filter((op) => matchesRdo(op, draft.orgId, draft.projectId, draft.date)).toArray()
    // Na mesma transação: ou o novo entra e o recusado sai, ou nada muda. Mandado de novo por outra aba, ele fica.
    const old = ops.find((entry) => entry.op_id === replaces)
    if (old) {
      if (old.status !== 'error') throw conflict('Resolva o envio anterior do RDO antes de salvar novas alterações.')
      await db.outbox.delete(old.op_id)
      ops = ops.filter((entry) => entry !== old)
      // O texto das edições encadeadas que dependiam dele foi recuperado para a tela e está neste novo envio. Só saem da fila
      // as que ainda não começaram e cujo conteúdo é exatamente o que foi recuperado; qualquer outra coisa fica e trava o salvamento.
      for (const id of recovered?.ids ?? []) {
        const entry = ops.find((candidate) => candidate.op_id === id)
        if (!entry) continue
        // Mudou depois de recuperada (outra aba), já começou ou já saiu: o texto dela não pode ser coberto às cegas.
        if (!isChainedWaiting(entry) || !sameContent(entry.payload as DraftInput, recovered!.content)) {
          throw conflict('Resolva o envio anterior do RDO antes de salvar novas alterações.')
        }
        await db.outbox.delete(entry.op_id)
        ops = ops.filter((candidate) => candidate !== entry)
      }
    }
    const op = ops.at(-1)
    if (!op) return enqueueAs(input, userId)
    const previous = op.payload as DraftPayload
    // Só o último envio pode ser o que já começou; tudo o que vem antes já foi resolvido (ou o RDO tem erro a resolver).
    if (ops.some((entry) => entry.status !== 'pending') || !previous.confirmedBase || draft.id !== previous.id
      || (base && !sameContent(previous, base)) || (!previous.started && !previous.chained && ops.length !== 1)) {
      throw conflict('Resolva o envio anterior do RDO antes de salvar novas alterações.')
    }
    if (previous.started) {
      // O envio anterior já saiu (ou está saindo) com o op_id dele e não pode mudar: a edição nova vai como segundo envio,
      // com a revisão resolvida quando o primeiro terminar. Nada fica só na tela.
      return enqueueAs({ ...input, payload: { ...draft, chained: true } satisfies DraftPayload }, userId)
    }
    if (!previous.chained && draft.revision !== previous.revision) {
      throw conflict('Resolva o envio anterior do RDO antes de salvar novas alterações.')
    }
    const sides = op.type === RDO_SIDES_OP || input.type === RDO_SIDES_OP
    const updated = { ...op, type: sides ? RDO_SIDES_OP : op.type === RDO_DRAFT_OP ? op.type : input.type,
      // Listas ausentes no salvamento novo não apagam as que o envio pendente já levava.
      payload: { ...draft, ...(previous.chained ? { chained: true as const } : {}), services: draft.services ?? previous.services,
        photos: draft.photos ?? previous.photos } }
    await db.outbox.put(updated)
    return updated
  })
}

export function matchesRdo(op: OutboxOp, orgId: string, projectId: string, date: string) {
  return isRdoOp(op) && op.org_id === orgId && op.project_id === projectId && (op.payload as DraftInput).date === date
}

export async function pendingDraft(userId: string, orgId: string, projectId: string, date: string) {
  const ops = await db.outbox.where('[user_id+status]').equals([userId, 'pending'])
    .filter((op) => matchesRdo(op, orgId, projectId, date)).toArray()
  return ops.at(-1)?.payload as DraftInput | undefined
}
