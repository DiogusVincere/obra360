// Destino pós-login guardado no aparelho, não no link mágico (G-03 #5):
// - o redirect do e-mail fica sempre exatamente /auth/callback (casa com additional_redirect_urls, sem curinga);
// - o token do convite não trafega pelo link mágico nem pelo servidor de autenticação.
// sessionStorage (e não localStorage): o destino pode conter token de convite e não pode ser consumido por outra pessoa
// que use o aparelho depois. Custo: abrir o link do e-mail em outra aba perde o destino (a pessoa cai no início e
// reabre o convite). Expira em 15 min, é apagado ao consumir e quando a conta muda.
const KEY = 'obra360.postLoginNext'
// Convite descartado porque a pessoa entrou com outro e-mail: a tela inicial explica (sem dizer o e-mail do convite).
const MISMATCH_KEY = 'obra360.inviteOtherEmail'
export const NEXT_TTL_MS = 15 * 60 * 1000
/** Destino ainda sem e-mail só vale para quem pedir o link logo em seguida, na mesma aba (evita ligar rota abandonada a outra pessoa). */
export const BIND_WINDOW_MS = 2 * 60 * 1000

/** Aceita só caminhos internos ("/x"), nunca "//host" ou URLs absolutas. */
export function safeNext(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/'
  // Caracteres de controle e "\" são normalizados pelo navegador (ex.: "/\t/host" vira "//host"): recusa.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return '/'
  try {
    const base = typeof location === 'undefined' ? 'http://localhost' : location.origin
    const url = new URL(value, base)
    if (url.origin !== new URL(base).origin || !url.pathname.startsWith('/') || url.pathname.startsWith('//')) return '/'
    // Nunca volta para o retorno do link nem para o login; fragmento fora (não recarrega a página se só ele muda).
    const lower = url.pathname.toLowerCase()
    if (lower.startsWith('/auth') || lower.startsWith('/entrar')) return '/'
    return value.split('#')[0] ?? '/'
  } catch {
    return '/'
  }
}

type Stored = { path?: unknown; email?: unknown; hint?: unknown; exp?: unknown; at?: unknown; via?: unknown }

export const normalizeEmail = (email: string | null | undefined) => (email ?? '').trim().toLowerCase()

function read(storage: Storage): Stored | null {
  try { return JSON.parse(storage.getItem(KEY) ?? 'null') as Stored | null } catch { return null }
}

/**
 * Guarda o destino. O destino é ligado a um e-mail (quando se sabe qual) e só vale para quem entrar com ele:
 * outra pessoa que use a aba depois não herda o destino de quem pediu o link e não o usou.
 */
export function saveNext(path: unknown, storage: Storage = sessionStorage, now = Date.now(), email?: string, hint?: string): void {
  const bound = normalizeEmail(email)
  // Armazenamento bloqueado ou cheio: sem destino guardado, a pessoa cai no início (nunca trava a navegação).
  try { storage.setItem(KEY, JSON.stringify({ path: safeNext(path), ...(bound ? { email: bound } : {}), ...(hint ? { hint } : {}), at: now, exp: now + NEXT_TTL_MS })) } catch { /* sem destino */ }
}

/**
 * Ao pedir o link de acesso: destino sem e-mail passa a valer para este e-mail; destino ligado a outro e-mail é descartado.
 */
export function bindNextEmail(email: string, storage: Storage = sessionStorage, now = Date.now()): void {
  const stored = read(storage)
  if (!stored) return
  const bound = normalizeEmail(email)
  try {
    bindStored(stored, bound, storage, now)
  } catch { /* armazenamento bloqueado */ }
}

/** `hint` do convite ("ab***@dominio"): o e-mail precisa começar igual e ter o mesmo domínio. */
export function matchesHint(email: string, hint: string) {
  const [prefix = '', domain = ''] = hint.split('***@')
  return !!domain && email.startsWith(prefix) && email.endsWith(`@${domain}`)
}

function bindStored(stored: Stored, bound: string, storage: Storage, now: number) {
  if (!bound) { storage.removeItem(KEY); return }
  if (typeof stored.email === 'string' && stored.email !== bound) { storage.removeItem(KEY); return }
  if (typeof stored.email !== 'string') {
    // Convite aberto por A e abandonado: outro e-mail que não bate com o do convite não herda o destino.
    if (typeof stored.hint === 'string' && !matchesHint(bound, stored.hint)) {
      storage.removeItem(KEY)
      storage.setItem(MISMATCH_KEY, '1')
      return
    }
    // Destino sem dono que ficou parado: descarta em vez de ligar a quem pediu o link agora.
    if (typeof stored.at !== 'number' || now - stored.at > BIND_WINDOW_MS) { storage.removeItem(KEY); return }
    storage.setItem(KEY, JSON.stringify({ ...stored, email: bound, via: 'request' }))
  }
}

/**
 * "Usar outro e-mail" depois de pedir o link: solta o e-mail ligado pelo pedido, para o convite poder seguir o destinatário certo.
 * Só vale para destino de convite (com dica) que o próprio pedido ligou a este e-mail; a dica continua barrando quem não é o
 * destinatário. Destino sem dica (rota comum) ou ligado de saída a um e-mail nunca é solto. Renova a janela de 2 min.
 */
export function releaseNextEmail(email: string, storage: Storage = sessionStorage, now = Date.now()): void {
  const stored = read(storage)
  if (!stored || stored.via !== 'request' || typeof stored.hint !== 'string' || stored.email !== normalizeEmail(email)) return
  try {
    storage.setItem(KEY, JSON.stringify({ path: stored.path, hint: stored.hint, exp: stored.exp, at: now }))
  } catch { /* armazenamento bloqueado */ }
}

/** Cópia do destino guardado, para devolvê-lo se a entrada falhar (ver `restoreNext`). */
export function snapshotNext(storage: Storage = sessionStorage): string | null {
  try { return storage.getItem(KEY) } catch { return null }
}

/**
 * Devolve o destino que a tentativa de entrada mexeu (`bindNextEmail` o apagou ou o ligou ao e-mail digitado) quando a
 * entrada não deu certo. `afterBind` é o valor logo depois do bind: só se o destino atual ainda é esse (ou sumiu) ele volta
 * a `raw`. Se mudou no meio da espera (outro convite aberto, por exemplo), não mexe.
 */
export function restoreNext(raw: string | null, afterBind: string | null, storage: Storage = sessionStorage): void {
  if (raw === null) return
  try {
    const current = storage.getItem(KEY)
    if (current === null || current === afterBind) storage.setItem(KEY, raw)
  } catch { /* armazenamento bloqueado */ }
}

/** Usa o destino só se foi ligado ao e-mail de quem acabou de entrar; senão descarta e vai ao início. Sempre apaga. */
export function consumeNext(userEmail: string | null | undefined, storage: Storage = sessionStorage, now = Date.now()): string {
  const stored = read(storage)
  try { storage.removeItem(KEY) } catch { /* armazenamento bloqueado */ }
  if (!stored || typeof stored.exp !== 'number' || stored.exp <= now) return '/'
  const email = normalizeEmail(userEmail)
  if (!email || typeof stored.email !== 'string' || stored.email !== email) return '/'
  return safeNext(stored.path)
}

/** Uma vez: houve um convite descartado por e-mail diferente? Lê e apaga o aviso. */
export function takeInviteMismatch(storage: Storage = sessionStorage): boolean {
  try {
    const found = storage.getItem(MISMATCH_KEY) === '1'
    storage.removeItem(MISMATCH_KEY)
    return found
  } catch { return false }
}

/** Esquece o destino guardado (troca de conta ou sessão encerrada). */
export function clearNext(storage: Storage = sessionStorage): void {
  try { storage.removeItem(KEY); storage.removeItem(MISMATCH_KEY) } catch { /* armazenamento bloqueado: nada a apagar */ }
}

/** Chave antiga (localStorage, compartilhada entre contas): removida na inicialização do app. */
export function clearLegacyNext(storage: Storage = localStorage): void {
  try { storage.removeItem(KEY) } catch { /* armazenamento bloqueado */ }
}
