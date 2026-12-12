import { loginRedirect } from './loginRedirect'

type Target = { path: string; meta: Record<string | symbol, unknown> }

/**
 * Guard do router (sem rede): rota pública sempre passa; sem usuário vai a /entrar limpo; em modo só leitura (sessão
 * vencida e sem rede) o usuário é o dono da cópia do aparelho, então a navegação segue, exceto a área da plataforma
 * e o portal do cliente, que dependem do servidor e não têm cópia no aparelho.
 */
export function authGuard(to: Target, user: unknown, readOnly: boolean): true | { path: string } {
  if (to.meta.public) return true
  if (!user) return loginRedirect(to.path)
  if (readOnly && (to.meta.platform || to.meta.portal)) return { path: '/' }
  return true
}
