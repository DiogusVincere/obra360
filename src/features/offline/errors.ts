// Classificação de falhas no envio: decide entre tentar de novo, pedir login ou mostrar erro ao usuário.
export type FailureKind = 'network' | 'session' | 'rejected'

type ErrorLike = { code?: unknown; message?: unknown; name?: unknown; status?: unknown }

// Falhas do servidor que passam sozinhas (conexão derrubada, conflito de concorrência, sobrecarga).
const TRANSIENT_SQLSTATE = /^(08|40|53|57|58)/

export function classifyFailure(err: unknown, online = typeof navigator === 'undefined' || navigator.onLine): FailureKind {
  if (!err || typeof err !== 'object') return 'network'
  const e = err as ErrorLike
  const code = typeof e.code === 'string' ? e.code : ''
  const name = typeof e.name === 'string' ? e.name : ''
  const message = typeof e.message === 'string' ? e.message : ''
  // Resposta do servidor vence o navigator.onLine (que erra: VPN, WebView, "Tentar de novo" com o aparelho dizendo
  // que está sem rede): um 401/403 real nunca vira falha de rede nem libera a cópia do aparelho.
  if (code === 'PGRST301' || code === 'PGRST303' || e.status === 401 || /jwt expired/i.test(message)) return 'session'
  if (name === 'AuthSessionMissingError') return 'session'
  // Resposta HTTP do gateway ou do PostgREST: 408, 429 e 5xx passam sozinhos (a operação fica na fila).
  if (typeof e.status === 'number' && (e.status === 408 || e.status === 429 || e.status >= 500)) return 'network'
  if (typeof e.status === 'number' && e.status >= 400) return 'rejected'
  if (TRANSIENT_SQLSTATE.test(code) || code === 'PGRST000' || code === 'PGRST001' || code === 'PGRST002') return 'network'
  if (code) return 'rejected'
  if (!online) return 'network'
  if (e.status === 0 || /fetch|network|load failed|timeout|abort/i.test(`${name} ${message}`)) return 'network'
  return 'rejected'
}

/**
 * Promise.all em que a recusa do servidor (401/403, RLS) vence a falha de rede de outra consulta: espera todas e, se
 * alguma foi recusada, é essa a falha devolvida. Sem isso, uma consulta que cai antes por rede levaria a tela para a
 * cópia do aparelho mesmo com a permissão revogada na outra.
 */
export async function allPreferRefusal<T extends readonly unknown[]>(promises: { [K in keyof T]: PromiseLike<T[K]> }): Promise<T> {
  const results = await Promise.allSettled((promises as readonly PromiseLike<unknown>[]).map((p) => Promise.resolve(p)))
  const failures = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []))
  if (failures.length) throw failures.find((f) => classifyFailure(f) !== 'network') ?? failures[0]
  return results.map((r) => (r as PromiseFulfilledResult<unknown>).value) as unknown as T
}

/** Espera antes da próxima tentativa: 1 s, 2 s, 4 s… até 5 min (ADR-0003). */
export function backoffMs(attempts: number): number {
  return Math.min(5 * 60_000, 1000 * 2 ** Math.max(0, Math.min(attempts, 20)))
}
