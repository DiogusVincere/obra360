// Envio da fila preso a um usuário (ADR-0003): enquanto uma operação de A está sendo enviada, nenhuma requisição do
// cliente Supabase sai com o token de outra pessoa (nem com a chave anônima, se a sessão acabou). O dono é conferido antes, mas o token só é
// resolvido na hora da requisição; sem esta trava, um login de B entre as duas etapas enviaria a operação de A com o JWT de B.
let pinned: string | null = null

export const SESSION_CHANGED = 'SessionChangedError'

/** Usuário dono da operação em envio (null = nenhuma operação em curso). Só um envio roda por vez. */
export function pinUser(userId: string | null) {
  pinned = userId
}

/**
 * Dono da aba: usuário com que a aba abriu (ou entrou). Toda requisição autenticada precisa ser dele; se outra pessoa
 * assumir a sessão no aparelho (outra aba), as ações diretas da tela antiga não saem com o token da pessoa nova.
 */
let expected: string | null = null
/** Aba condenada (sessão perdida ou outra pessoa assumiu): o dono nunca mais muda; só recarregar a página libera. */
let condemned = false
export function condemnTab() { condemned = true }
export const isTabCondemned = () => condemned
export function setExpectedUser(userId: string | null) {
  if (!condemned) expected = userId
}
export function resetTabForTests() { condemned = false; expected = null }
export function expectedUser() { return expected }

export function pinnedUser() {
  return pinned
}

/** Campo `sub` de um JWT (sem validar assinatura: só identifica de quem é o token). */
export function jwtSub(token: string): string | null {
  try {
    const part = token.split('.')[1]
    if (!part) return null
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const json = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
    const sub = (JSON.parse(json) as { sub?: unknown }).sub
    return typeof sub === 'string' ? sub : null
  } catch {
    return null
  }
}

function bearer(input: RequestInfo | URL, init?: RequestInit): string | null {
  const headers = new Headers(init?.headers ?? (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined))
  const value = headers.get('Authorization')
  return value?.match(/^Bearer\s+(.+)$/i)?.[1] ?? null
}

function requestUrl(input: RequestInfo | URL): URL | null {
  try {
    return new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
  } catch { return null }
}

/**
 * `fetch` do cliente Supabase: com dono (envio em curso ou aba), aborta se o token não for do dono da operação E do dono da aba.
 * `authOrigin`: origem do Supabase; só os endpoints token, otp e verify dela (POST) vão com a chave pública, sem `sub`.
 */
export function guardedFetch(inner: typeof fetch = (...args) => fetch(...args), authOrigin?: string): typeof fetch {
  return (input, init) => {
    const token = bearer(input, init)
    if (token && (pinned || expected)) {
      const url = requestUrl(input)
      // Só POST ao Auth do Supabase: renovação, pedido de link (otp) e confirmação (verify) saem com a chave pública, sem `sub`.
      const refresh = !!authOrigin && url?.origin === new URL(authOrigin).origin && (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase() === 'POST'
        && ['/auth/v1/token', '/auth/v1/otp', '/auth/v1/verify'].includes(url.pathname)
      if (!refresh && [pinned, expected].some((owner) => owner && jwtSub(token) !== owner)) {
        return Promise.reject(Object.assign(new Error('Sessão alterada durante o envio.'), { name: SESSION_CHANGED, status: 401 }))
      }
    }
    return inner(input, init)
  }
}
