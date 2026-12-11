import { safeResumePath } from './identity'
import { saveNext } from './next'

/**
 * Destino do guard para quem não está logado: sempre `/entrar` limpo. O caminho (sem query, nunca convite nem
 * /auth) fica no sessionStorage com TTL, não na URL (a query pode trazer token).
 */
export function loginRedirect(path: string, save: (p: string) => void = (p) => saveNext(p)): { path: '/entrar' } {
  const resume = safeResumePath(path)
  if (resume) save(resume)
  return { path: '/entrar' }
}
