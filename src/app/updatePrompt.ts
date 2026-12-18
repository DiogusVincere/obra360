// Pergunta antes de atualizar o app (ADR-0016). Separado de pwa.ts para não entrar na abertura do portal: baixa com o UpdateBanner.
import { offlineDbState, type OfflineDbState } from '@/features/offline/rawDb'
import { hasOpenLink, hasUnsavedEdits } from '@/shared/lib/unsavedEdits'

export type PendingDeps = {
  /** Itens ainda não enviados neste aparelho (rejeita se não for possível contar); 'sem-sessao' esconde a contagem (também no portal). */
  countPending: () => Promise<PendingCount>
  unsaved?: () => boolean
}
export type PendingCount = number | 'sem-sessao'

export function pendingMessage(count: number): string {
  if (count === 1) return 'Há 1 item ainda não enviado. Ele continua guardado neste aparelho. Atualizar agora?'
  return `Há ${count} itens ainda não enviados. Eles continuam guardados neste aparelho. Atualizar agora?`
}

export const UNKNOWN_PENDING_MESSAGE = 'Não foi possível verificar os itens não enviados. '
  + 'Eles continuam guardados neste aparelho. Atualizar agora?'
/** Sem sessão ou no portal: não revela quantos itens há no aparelho. */
export const NO_SESSION_PENDING_MESSAGE = 'Pode haver itens ainda não enviados neste aparelho. '
  + 'Eles continuam guardados. Atualizar agora?'
export const UNSAVED_EDITS_MESSAGE = 'Há alterações nesta tela que ainda não foram salvas e serão perdidas. Atualizar agora?'
export const OPEN_LINK_MESSAGE = 'Depois de atualizar, abra de novo o link do relatório que você recebeu. Atualizar agora?'

/** Pergunta a mostrar antes de atualizar: null quando não há pendências. Não bloqueia: a fila fica no IndexedDB. */
export async function pendingPrompt(deps: PendingDeps): Promise<string | null> {
  if ((deps.unsaved ?? hasUnsavedEdits)()) return UNSAVED_EDITS_MESSAGE
  if (hasOpenLink()) return OPEN_LINK_MESSAGE
  try {
    const count = await deps.countPending()
    if (count === 'sem-sessao') return NO_SESSION_PENDING_MESSAGE
    return count > 0 ? pendingMessage(count) : null
  } catch {
    return UNKNOWN_PENDING_MESSAGE
  }
}

export type CountDeps = {
  dbState: () => Promise<OfflineDbState>
  isPortal: () => boolean
  userId: () => Promise<string | null | undefined>
  countAll: () => Promise<number>
  countByUser: (uid: string) => Promise<number>
}

export function realCountDeps(isPortal: () => boolean): CountDeps {
  return {
    dbState: offlineDbState,
    isPortal,
    userId: async () => (await (await import('@/services/supabase')).supabase.auth.getSession()).data.session?.user.id,
    countAll: async () => (await import('@/features/offline/db')).db.outbox.count(),
    countByUser: async (uid) => (await import('@/features/offline/db')).db.outbox.where('user_id').equals(uid).count(),
  }
}

/**
 * Pendências no aparelho. Com sessão: as da pessoa atual; sem sessão: 'sem-sessao' se a fila tiver algo (de
 * qualquer conta; a contagem não é mostrada), nunca 0 por falta de sessão. No portal, a contagem também não é
 * mostrada, mesmo com a sessão da equipe: quem olha a tela pode ser o cliente. Sem banco (ou no portal sem como saber),
 * 0 sem criar o banco.
 */
export async function countPendingOps(deps: CountDeps): Promise<PendingCount> {
  const state = await deps.dbState()
  if (state === 'nao' || (state === 'incerto' && deps.isPortal())) return 0
  const uid = await deps.userId()
  const count = await (uid ? deps.countByUser(uid) : deps.countAll())
  return count > 0 && (!uid || deps.isPortal()) ? 'sem-sessao' : count
}
