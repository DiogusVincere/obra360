// Destino pós-login guardado no aparelho, não no link mágico (G-03 #5):
// - o redirect do e-mail fica sempre exatamente /auth/callback (casa com additional_redirect_urls, sem curinga);
// - o token do convite não trafega pelo link mágico nem pelo servidor de autenticação.
// sessionStorage (e não localStorage): o destino pode conter token de convite e não pode ser consumido por outra pessoa
// que use o aparelho depois. Custo: abrir o link do e-mail em outra aba perde o destino (a pessoa cai no início e
// reabre o convite). Expira em 15 min, é apagado ao consumir e quando a conta muda.
const KEY = 'obra360.postLoginNext'
export const NEXT_TTL_MS = 15 * 60 * 1000

/** Aceita só caminhos internos ("/x"), nunca "//host" ou URLs absolutas. */
export function safeNext(value: unknown): string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : '/'
}

export function saveNext(path: unknown, storage: Storage = sessionStorage, now = Date.now()): void {
  storage.setItem(KEY, JSON.stringify({ path: safeNext(path), exp: now + NEXT_TTL_MS }))
}

export function consumeNext(storage: Storage = sessionStorage, now = Date.now()): string {
  const raw = storage.getItem(KEY)
  storage.removeItem(KEY)
  if (!raw) return '/'
  try {
    const { path, exp } = JSON.parse(raw) as { path?: unknown; exp?: unknown }
    return typeof exp === 'number' && exp > now ? safeNext(path) : '/'
  } catch {
    return '/'
  }
}

/** Esquece o destino guardado (troca de conta ou sessão encerrada). */
export function clearNext(storage: Storage = sessionStorage): void {
  try { storage.removeItem(KEY) } catch { /* armazenamento bloqueado: nada a apagar */ }
}
