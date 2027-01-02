// Linha do tempo do portal: regras puras (espelham o gatilho publication_guard).
export type UpdateRow = { published_at: string | null; archived_at: string | null }
export type UpdateState = 'draft' | 'scheduled' | 'published' | 'archived'
export type PublishMode = 'draft' | 'now' | 'schedule'

export const stateLabels: Record<UpdateState, string> = {
  draft: 'Rascunho', scheduled: 'Agendado', published: 'Publicado no portal', archived: 'Arquivado (fora do portal)',
}

export function updateState(row: UpdateRow, now: number = Date.now()): UpdateState {
  if (row.archived_at) return 'archived'
  if (!row.published_at) return 'draft'
  return Date.parse(row.published_at) <= now ? 'published' : 'scheduled'
}

/** Só rascunho e agendada mudam; publicada só pode ser arquivada (correção = nova publicação). */
export const canEdit = (row: UpdateRow, now?: number) => ['draft', 'scheduled'].includes(updateState(row, now))
/** Qualquer aviso não arquivado sai da lista ao arquivar (rascunho criado por engano também). */
export const canArchive = (row: UpdateRow, now?: number) => updateState(row, now) !== 'archived'

// Padrões de dado pessoal no texto ao cliente. Só alertam: o telefone pode ser o da obra.
const personalPatterns: [string, RegExp][] = [
  ['CNPJ', /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/],
  ['CPF', /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/],
  ['e-mail', /[^\s@]+@[^\s@]+\.[^\s@]+/],
  ['telefone', /(?:\+55\s?)?(?:\(\d{2}\)|\b\d{2})[\s-]?9?\d{4}[\s-]?\d{4}\b/],
]

/**
 * Tipos de dado pessoal que o texto parece conter (CPF, CNPJ, e-mail, telefone), na ordem acima.
 * O trecho já reconhecido como CNPJ/CPF sai da busca seguinte: 11 dígitos seguidos não contam também como telefone.
 */
export function personalDataKinds(...texts: string[]): string[] {
  let text = texts.join('\n')
  const kinds: string[] = []
  for (const [kind, pattern] of personalPatterns) {
    if (!pattern.test(text)) continue
    kinds.push(kind)
    if (kind === 'CNPJ' || kind === 'CPF') text = text.replace(new RegExp(pattern.source, 'g'), ' ')
  }
  return kinds
}

/** Lista em português: "CPF", "CPF e telefone", "CPF, telefone e e-mail". */
export function joinList(items: string[]): string {
  if (items.length < 2) return items.join('')
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`
}

/** Tipos que o cliente pode ler como aceite, laudo ou comprovante técnico. */
export const formalTypes: string[] = ['validation', 'delivery', 'report', 'document']
/** Aviso "Etapa validada" não bloqueia a publicação, mas o percentual do portal depende da fotografia. */
export const photoReminder = 'O percentual mostrado ao cliente só muda depois que você registrar e publicar a fotografia de progresso.'
export const legalDisclaimer = 'Aviso informativo; não substitui laudo, ART/RRT/TRT nem aceite formal.'

/** Texto do botão de envio (e o de andamento) conforme a ação escolhida. */
export const submitLabels: Record<PublishMode, { label: string; busy: string }> = {
  draft: { label: 'Salvar rascunho', busy: 'Salvando…' },
  now: { label: 'Publicar agora', busy: 'Publicando…' },
  schedule: { label: 'Agendar publicação', busy: 'Agendando…' },
}

/** Prefixo da data na lista: data já passada é publicação; futura é agendamento. */
export function datePrefix(publishedAtIso: string | null, now: number = Date.now()): string {
  if (!publishedAtIso) return ''
  return Date.parse(publishedAtIso) <= now ? 'Publicado em' : 'Agendado para'
}

/** Título curto para o nome acessível dos botões da lista. */
export function shortTitle(title: string, max = 40): string {
  return title.length > max ? `${title.slice(0, max - 1).trimEnd()}…` : title
}

export type FieldErrors = Partial<Record<'title' | 'body' | 'scheduledFor', string>>

/** Erros por campo, na ordem da tela. Vazio = pode salvar. */
export function validateUpdate(f: { title: string; body: string; mode: PublishMode; scheduledFor: string }, now: number = Date.now()): FieldErrors {
  const errors: FieldErrors = {}
  if (!f.title.trim()) errors.title = 'Informe o título do aviso.'
  if (!f.body.trim()) errors.body = 'Escreva o texto do aviso ao cliente.'
  const when = publishedAt(f.mode, f.scheduledFor, now)
  if ('error' in when) errors.scheduledFor = when.error
  return errors
}

// A lista mostra America/Sao_Paulo (AGENTS.md §6): o campo de agendamento usa o mesmo fuso, não o do aparelho.
const TZ = 'America/Sao_Paulo'
const wall = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit',
  day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })

/** Diferença (ms) entre o relógio de São Paulo e o UTC no instante `t`. */
function saoPauloOffset(t: number): number {
  const p = Object.fromEntries(wall.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]))
  return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000
}

/** ISO (UTC) → valor de <input type="datetime-local"> no horário de São Paulo. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  return new Date(t + saoPauloOffset(t)).toISOString().slice(0, 16)
}

/** Valor de <input type="datetime-local"> (horário de São Paulo) → instante em ms; NaN se inválido. */
function parseSaoPaulo(local: string): number {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(local)) return Number.NaN
  const asUtc = Date.parse(`${local.length === 16 ? `${local}:00` : local}Z`)
  return asUtc - saoPauloOffset(asUtc - saoPauloOffset(asUtc))
}

/**
 * Data de publicação a gravar. `local` vem de <input type="datetime-local"> (horário de São Paulo).
 * Devolve a mensagem de erro quando a data agendada não é futura.
 */
export const MIN_SCHEDULE_AHEAD_MS = 6 * 60 * 1000

export function publishedAt(mode: PublishMode, local: string, now: number = Date.now()): { value: string | null } | { error: string } {
  if (mode === 'draft') return { value: null }
  if (mode === 'now') return { value: 'now' }
  const at = parseSaoPaulo(local)
  if (Number.isNaN(at)) return { error: 'Informe a data e a hora do agendamento.' }
  // Folga para o relógio do aparelho: atrasado até 6 min, o horário ainda chega ao servidor no futuro e fica agendado.
  if (at < now + MIN_SCHEDULE_AHEAD_MS) {
    return { error: 'Agende com pelo menos 6 minutos de antecedência. Para publicar já, escolha "Publicar agora".' }
  }
  return { value: new Date(at).toISOString() }
}

/** O servidor trocou o horário agendado pelo dele (relógio do aparelho atrasado: o horário já tinha passado). */
export function scheduleBecameNow(requested: string | null, saved: string | null): boolean {
  if (!requested || !saved) return false
  return Math.abs(Date.parse(saved) - Date.parse(requested)) > 1000
}
