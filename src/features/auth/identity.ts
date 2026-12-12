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
  /** Esconde e desativa a tela já (antes da espera pela limpeza). */
  begin?: () => void
  /** Guarda o caminho (sem query) para voltar depois do login; a URL de /entrar fica sempre limpa. */
  saveResume?: (path: string) => void
  /** Lê e apaga o destino pós-login guardado (usado quando a conta nova acaba de entrar pelo link de acesso). */
  consumeNext?: () => string
  /** Termina a limpeza do aparelho em andamento (cache de leitura) antes de recarregar. */
  settle?: () => Promise<unknown>
  /** Troca a página inteira, descartando a memória da aba. */
  go: (url: string) => void
  /** Caminho atual da aba (sem origem). */
  path: () => string
}

/** Teto de espera pela limpeza do IndexedDB antes de recarregar. */
export const SETTLE_TIMEOUT_MS = 1500

/** Compara sem diferenciar caixa (o roteador também não diferencia). */
const isPath = (path: string, prefix: string) => {
  const p = path.toLowerCase()
  return p === prefix || p.startsWith(`${prefix}/`) || p.startsWith(`${prefix}?`)
}

/** Só o caminho, sem query nem fragmento; rotas de convite (token no caminho) não viram destino. */
export function safeResumePath(path: string): string | null {
  const pure = path.split(/[?#]/)[0] ?? '/'
  return !pure || pure === '/' || isPath(pure, '/convite') || isPath(pure, '/auth') || isPath(pure, '/entrar') ? null : pure
}

/**
 * Devolve a URL para onde a aba foi mandada (null se nada mudou). Espera a limpeza do cache (com teto) antes de recarregar.
 * "lost": /entrar, com o caminho atual guardado na aba (sem query, sem convite; nada se foi "Sair" ou tela pública).
 * "switched": início; no retorno do link de acesso vai direto ao destino da conta nova (o `code` PKCE já foi consumido).
 */
export async function handleIdentityChange(change: IdentityChange, deps: IdentityDeps, options: { intentional?: boolean } = {}): Promise<string | null> {
  if (change === 'none') return null
  deps.freeze()
  deps.begin?.()
  const path = deps.path()
  const onCallback = isPath(path, '/auth/callback')
  // Falha de armazenamento (sessionStorage bloqueado ou cheio) nunca impede o reload: cai no destino padrão.
  let url = change === 'switched' ? '/' : '/entrar'
  try {
    if (change === 'switched' && onCallback) {
      url = deps.consumeNext?.() ?? '/'
    } else {
      deps.clearNext()
      if (change === 'lost') {
        const resume = options.intentional || isPath(path, '/entrar') ? null : safeResumePath(path)
        if (resume) deps.saveResume?.(resume)
      }
    }
    if (deps.settle) {
      await Promise.race([deps.settle().catch(() => undefined), new Promise((r) => setTimeout(r, SETTLE_TIMEOUT_MS))])
    }
  } catch {
    // segue para o reload
  }
  deps.go(url)
  return url
}
