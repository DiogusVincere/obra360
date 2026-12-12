// Cache de leitura x sessão (ADR-0003, LGPD): dados de um usuário não ficam no aparelho depois que a sessão dele
// termina, inclusive quando termina sem clicar em "Sair" (outra aba, refresh token inválido ao abrir o app).
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'

type Deps = {
  clearAll: () => Promise<unknown>
  prune: (userId: string) => Promise<unknown>
  /** Há cache no aparelho para limpar? Evita abrir (e criar) o banco local em aparelho que nunca guardou nada. */
  hasData: () => Promise<boolean>
  onSignedOut?: () => void
  onSignedIn?: () => void
  /** A limpeza falhou (ex.: IndexedDB indisponível): o dado pode ter ficado no aparelho; nova tentativa na próxima chance. */
  onClearFailed?: (error: unknown) => void
}

type AuthLike = {
  onAuthStateChange(callback: (event: AuthChangeEvent, session: Session | null) => void):
    { data: { subscription: { unsubscribe(): void } } }
}

/**
 * Registra o vigia ANTES de ler a sessão: a recuperação da sessão salva pode emitir SIGNED_OUT (refresh inválido)
 * logo ao abrir o app. `afterInit` fecha a brecha se o evento já tiver passado, ou se a limpeza dele falhou:
 * sem sessão e sem token guardado, a sessão foi encerrada de vez. Falha de rede preserva o token e não limpa nada.
 */
export function watchSessionCache(auth: AuthLike, deps: Deps, hasStoredSession: () => boolean) {
  let lastUserId: string | null = null
  // Resultado da última limpeza (true = limpou). Só conta como feita se deu certo: falha volta a ser tentada.
  let lastClear: Promise<boolean> | null = null
  let clearFailed = false
  // Prune que falhou (uid) e prunes em andamento.
  let pruneFailedFor: string | null = null
  const pruning = new Set<Promise<unknown>>()
  const clearAll = () => {
    // Sem await: o callback do supabase-js precisa ser síncrono. Corrida conhecida e aceita: SIGNED_OUT seguido de
    // novo login muito rápido (outra aba) pode apagar o cache recém-gravado do próximo usuário. Custa só uma nova
    // leitura pela rede, nunca deixa dado de outra pessoa.
    lastClear = deps.clearAll().then(() => { clearFailed = false; return true }, (error: unknown) => {
      clearFailed = true
      deps.onClearFailed?.(error)
      return false
    })
    deps.onSignedOut?.()
  }
  const storedSession = () => {
    // Sem acesso ao localStorage (bloqueado pelo navegador) também não há sessão guardada: não trava a abertura.
    try { return hasStoredSession() } catch { return false }
  }
  const { data } = auth.onAuthStateChange((event, session) => {
    const uid = session?.user.id ?? null
    // Limpeza que falhou antes é refeita no próximo evento sem usuário; com usuário, o prune do login remove o que sobrou.
    if (event === 'SIGNED_OUT' || (clearFailed && !uid)) clearAll()
    if (uid && (uid !== lastUserId || pruneFailedFor === uid)) {
      const run = deps.prune(uid).then(() => { if (pruneFailedFor === uid) pruneFailedFor = null }, (error: unknown) => {
        pruneFailedFor = uid
        deps.onClearFailed?.(error)
      })
      pruning.add(run)
      void run.finally(() => pruning.delete(run))
    }
    lastUserId = uid
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') deps.onSignedIn?.()
  })
  return {
    /** Chamado quando a leitura da sessão termina. Não bloqueia a abertura do app (pode rodar em segundo plano). */
    async afterInit(session: Session | null) {
      if (session) return
      if (lastClear && await lastClear) return
      if (storedSession()) return
      // Alguém entrou depois da abertura: o cache gravado agora é dessa pessoa, não pode ser apagado por esta limpeza.
      if (lastUserId) return
      if (!(await deps.hasData().catch(() => true))) return
      if (lastUserId) return
      clearAll()
      await lastClear
    },
    /** Limpezas em andamento (para esperar antes de recarregar a aba). */
    async settled() { await Promise.allSettled([lastClear, ...pruning]) },
    stop() { data.subscription.unsubscribe() },
  }
}
