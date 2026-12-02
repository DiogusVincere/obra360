// Destino pós-login guardado no aparelho, não no link mágico (G-03 #5):
// - o redirect do e-mail fica sempre exatamente /auth/callback (casa com additional_redirect_urls, sem curinga);
// - o token do convite não trafega pelo link mágico nem pelo servidor de autenticação.
// localStorage (e não sessionStorage) porque o link do e-mail costuma abrir em outra aba. Expira em 1 h.
const KEY = 'obra360.postLoginNext'
const TTL_MS = 60 * 60 * 1000

/** Aceita só caminhos internos ("/x"), nunca "//host" ou URLs absolutas. */
export function safeNext(value: unknown): string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : '/'
}

export function saveNext(path: unknown, storage: Storage = localStorage, now = Date.now()): void {
  storage.setItem(KEY, JSON.stringify({ path: safeNext(path), exp: now + TTL_MS }))
}

export function consumeNext(storage: Storage = localStorage, now = Date.now()): string {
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
