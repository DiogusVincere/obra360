// Retorno do link de acesso (/auth/callback): descobrir se o link falhou mesmo havendo uma sessão (de outra pessoa).
export type PreExchange = { hadCode: boolean; hadError: boolean; preUserId: string | null }
let captured: PreExchange = { hadCode: false, hadError: false, preUserId: null }

/** Lê a URL e a sessão guardada ANTES de o supabase-js trocar o código (que roda assíncrono, logo após a criação do cliente). */
export function capturePreExchange(storageKey: string, search = window.location.search, hash = window.location.hash, storage: Storage = localStorage): PreExchange {
  const query = new URLSearchParams(search)
  let preUserId: string | null = null
  try {
    const raw = JSON.parse(storage.getItem(storageKey) ?? 'null') as { user?: { id?: unknown } } | null
    preUserId = typeof raw?.user?.id === 'string' ? raw.user.id : null
  } catch { /* sem sessão legível */ }
  captured = {
    hadCode: query.has('code'),
    hadError: ['error', 'error_code', 'error_description'].some((k) => query.has(k)) || /(^|[#&])(error|error_code|error_description)=/.test(hash),
    preUserId,
  }
  return captured
}

export const preExchange = () => captured

/**
 * Falhou se veio erro na URL, ou se havia código e a sessão que existe agora ainda é a de antes do link
 * (a troca não aconteceu: quem está conectado é a outra pessoa).
 */
export function callbackFailed(pre: PreExchange, sessionUserId: string | null): boolean {
  if (pre.hadError) return true
  return pre.hadCode && !!pre.preUserId && pre.preUserId === sessionUserId
}

/** "paulo@exemplo.com" -> "p***@exemplo.com" (não expõe o e-mail inteiro na tela de um aparelho compartilhado). */
export function maskEmail(email: string | null | undefined): string {
  const [name = '', domain = ''] = (email ?? '').split('@')
  if (!name || !domain) return 'outra conta'
  return `${name.slice(0, 1)}***@${domain}`
}
