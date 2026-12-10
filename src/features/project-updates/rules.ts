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
export const canArchive = (row: UpdateRow, now?: number) => updateState(row, now) === 'published'

/**
 * Data de publicação a gravar. `local` vem de <input type="datetime-local"> (horário do aparelho).
 * Devolve a mensagem de erro quando a data agendada não é futura.
 */
export function publishedAt(mode: PublishMode, local: string, now: number = Date.now()): { value: string | null } | { error: string } {
  if (mode === 'draft') return { value: null }
  if (mode === 'now') return { value: new Date(now).toISOString() }
  const at = Date.parse(local)
  if (Number.isNaN(at)) return { error: 'Informe a data e a hora do agendamento.' }
  if (at <= now) return { error: 'O agendamento precisa ser no futuro. Para publicar agora, escolha "Publicar agora".' }
  return { value: new Date(at).toISOString() }
}
