// Linha do tempo do portal: regras puras (espelham o gatilho publication_guard).
export type UpdateRow = { published_at: string | null; archived_at: string | null }
export type UpdateState = 'draft' | 'scheduled' | 'published' | 'archived'
export type PublishMode = 'draft' | 'now' | 'schedule'

export const stateLabels: Record<UpdateState, string> = {
  draft: 'Rascunho', scheduled: 'Agendada', published: 'Publicada no portal', archived: 'Arquivada (fora do portal)',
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

/** Tipos de dado pessoal que o texto parece conter (CPF, CNPJ, e-mail, telefone), na ordem acima. */
export function personalDataKinds(...texts: string[]): string[] {
  const text = texts.join('\n')
  return personalPatterns.filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind)
}

/** ISO (UTC) → valor de <input type="datetime-local"> no horário do aparelho. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * Data de publicação a gravar. `local` vem de <input type="datetime-local"> (horário do aparelho).
 * Devolve a mensagem de erro quando a data agendada não é futura.
 */
export const MIN_SCHEDULE_AHEAD_MS = 6 * 60 * 1000

export function publishedAt(mode: PublishMode, local: string, now: number = Date.now()): { value: string | null } | { error: string } {
  if (mode === 'draft') return { value: null }
  if (mode === 'now') return { value: new Date(now).toISOString() }
  const at = Date.parse(local)
  if (Number.isNaN(at)) return { error: 'Informe a data e a hora do agendamento.' }
  // O servidor trata como "agora" qualquer horário a menos de 5 min (migração 20261216000100);
  // exigir 6 min evita mostrar "agendado" e publicar na hora.
  if (at < now + MIN_SCHEDULE_AHEAD_MS) {
    return { error: 'Agende com pelo menos 6 minutos de antecedência. Para publicar já, escolha "Publicar agora".' }
  }
  return { value: new Date(at).toISOString() }
}

/** O servidor trocou o horário agendado pelo dele (agendamento caiu na janela de 5 min). */
export function scheduleBecameNow(requested: string | null, saved: string | null): boolean {
  if (!requested || !saved) return false
  return Math.abs(Date.parse(saved) - Date.parse(requested)) > 1000
}
