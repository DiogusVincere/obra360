// Identidade da aba (aparelho compartilhado): quando a sessão acaba de vez ou outra pessoa assume, nada do usuário
// anterior pode continuar na tela nem na memória (stores, telas abertas). O guard do router só roda ao navegar; aqui a
// aba é recarregada na hora.
export type IdentityChange = 'none' | 'lost' | 'switched'

/** `prev`/`next`: id do usuário antes e depois do evento de autenticação (null = sem sessão). */
export function classifyIdentityChange(prev: string | null, next: string | null): IdentityChange {
  if (!prev || prev === next) return 'none'
  return next ? 'switched' : 'lost'
}

export type IdentityDeps = {
  /** Bloqueia novas entradas na fila (nenhuma ação da tela antiga pode ser gravada com o usuário novo). */
  freeze: () => void
  /** Apaga o destino pós-login guardado (pode conter token de convite da conta anterior). */
  clearNext: () => void
  /** Troca a página inteira, descartando a memória da aba. */
  go: (url: string) => void
  /** Caminho atual da aba (sem origem). */
  path: () => string
}

const isPath = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`)

/**
 * Devolve a URL para onde a aba foi mandada (null se nada mudou).
 * "lost": /entrar, com o caminho atual em `next` (exceto saída pedida pelo usuário ou tela pública).
 * "switched": início da conta nova (ou recarrega o retorno do link de acesso, que consome o destino da conta nova).
 */
export function handleIdentityChange(change: IdentityChange, deps: IdentityDeps, options: { intentional?: boolean } = {}): string | null {
  if (change === 'none') return null
  deps.freeze()
  deps.clearNext()
  const path = deps.path()
  let url: string
  if (change === 'switched') url = isPath(path, '/auth/callback') ? path : '/'
  else if (options.intentional || isPath(path, '/entrar') || isPath(path, '/auth/callback')) url = '/entrar'
  else url = `/entrar?next=${encodeURIComponent(path)}`
  deps.go(url)
  return url
}
