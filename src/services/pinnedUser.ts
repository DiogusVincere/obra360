// Envio da fila preso a um usuário (ADR-0003): enquanto uma operação de A está sendo enviada, nenhuma requisição do
// cliente Supabase sai com o token de outra pessoa (nem com a chave anônima, se a sessão acabou). O dono é conferido antes, mas o token só é
// resolvido na hora da requisição; sem esta trava, um login de B entre as duas etapas enviaria a operação de A com o JWT de B.
import { writesBlocked } from '@/features/offline/readOnlyMode'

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

/** `exp` e `iat` (em ms) do JWT, sem validar assinatura. Usados para não confiar só no `expires_at` guardado, que é editável. */
export function jwtTimes(token: string): { expMs: number; iatMs: number | null } | null {
  try {
    const part = token.split('.')[1]
    if (!part) return null
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const claims = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))) as { exp?: unknown; iat?: unknown }
    if (typeof claims.exp !== 'number') return null
    return { expMs: claims.exp * 1000, iatMs: typeof claims.iat === 'number' ? claims.iat * 1000 : null }
  } catch {
    return null
  }
}

function bearer(input: RequestInfo | URL, init?: RequestInit): string | null {
  const headers = new Headers(init?.headers ?? (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined))
  const value = headers.get('Authorization')
  return value?.match(/^Bearer\s+(.+)$/i)?.[1] ?? null
}

/** `fetch` do cliente Supabase: com envio em curso, aborta se o token não for do dono da operação. */
export function guardedFetch(inner: typeof fetch = (...args) => fetch(...args)): typeof fetch {
  return (input, init) => {
    // Modo só leitura (sem rede e login vencido): barreira central. Só GET/HEAD e a renovação do token saem; qualquer
    // outra escrita falha como falta de rede (nada chega ao servidor, a tela trata como offline).
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    // Renovação do token: leva só o refresh token (o `Authorization` é a chave pública), não há dono a conferir.
    const isTokenCall = /\/auth\/v1\/token(\?|$)/.test(url)
    if (writesBlocked.value) {
      const method = (init?.method ?? (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')).toUpperCase()
      if (method !== 'GET' && method !== 'HEAD' && !isTokenCall) {
        return Promise.reject(new TypeError('Failed to fetch'))
      }
    }
    const owner = pinned ?? expected
    if (owner && !isTokenCall) {
      const token = bearer(input, init)
      // Sem Authorization (ex.: renovação do token no endpoint de auth) não há identidade a conferir.
      if (token && jwtSub(token) !== owner) {
        return Promise.reject(Object.assign(new Error('Sessão alterada durante o envio.'), { name: SESSION_CHANGED, status: 401 }))
      }
    }
    return inner(input, init)
  }
}
