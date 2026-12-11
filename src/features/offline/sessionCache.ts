// Cache de leitura x sessão (ADR-0003, LGPD): dados de um usuário não ficam no aparelho depois que a sessão dele
// termina, inclusive quando termina sem clicar em "Sair" (outra aba, refresh token inválido ao abrir o app).
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'

type Deps = {
  clearAll: () => Promise<unknown>
  prune: (userId: string) => Promise<unknown>
  onSignedOut?: () => void
  onSignedIn?: () => void
}

type AuthLike = {
  onAuthStateChange(callback: (event: AuthChangeEvent, session: Session | null) => void): unknown
}

/**
 * Registra o vigia ANTES de ler a sessão: a recuperação da sessão salva pode emitir SIGNED_OUT (refresh inválido)
 * logo ao abrir o app. Devolve `afterInit`, que fecha a brecha se o evento já tiver passado: sem sessão e sem
 * token guardado, a sessão foi encerrada de vez (falha de rede preserva o token e não limpa nada).
 */
export function watchSessionCache(auth: AuthLike, deps: Deps, hasStoredSession: () => boolean) {
  let lastUserId: string | null = null
  let cleared = false
  const clearAll = () => {
    cleared = true
    void deps.clearAll().catch(() => undefined)
    deps.onSignedOut?.()
  }
  auth.onAuthStateChange((event, session) => {
    const uid = session?.user.id ?? null
    if (event === 'SIGNED_OUT') clearAll()
    if (uid && uid !== lastUserId) void deps.prune(uid).catch(() => undefined)
    lastUserId = uid
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') deps.onSignedIn?.()
  })
  return {
    afterInit(session: Session | null) {
      if (!session && !cleared && !hasStoredSession()) clearAll()
    },
  }
}
