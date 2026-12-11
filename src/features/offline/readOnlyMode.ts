// Modo "só leitura" (decisão do produto, ADR-0003): sem rede E com o login vencido, o app mostra a cópia do aparelho
// do último usuário em vez de mandar para /entrar. Nada é gravado, enviado nem apagado nesse modo; quem comanda a
// saída é a volta da rede (ver `probeRecovery`). Telas consultam `readOnlyOffline`; o `cachedRead` não muda.
import { computed, readonly, shallowRef } from 'vue'
import { jwtSub } from '@/services/pinnedUser'

export const READ_ONLY_BANNER = 'Sem conexão e com o login vencido. Você está vendo a cópia deste aparelho, só para leitura. '
  + 'Conecte-se e entre de novo para registrar.'
export const READ_ONLY_REASON = 'Somente leitura: sem conexão e com o login vencido.'

/** Depois de tanto tempo do vencimento da sessão, a cópia não abre mais em modo só leitura (aparelho compartilhado). */
export const READ_ONLY_MAX_AGE_MS = 7 * 24 * 60 * 60_000
/** Mesma margem de expiração do supabase-js (EXPIRY_MARGIN_MS): ele já tenta renovar nesse intervalo. */
export const EXPIRY_MARGIN_MS = 90_000
/** No máximo um recarregamento de recuperação por aba dentro desta janela (evita laço com rede lenta ou relógio errado). */
export const RECOVERY_RELOAD_WINDOW_MS = 2 * 60_000
const RELOAD_KEY = 'obra360.readOnlyReload'

export type FrozenIdentity = { uid: string; email: string | null; expiresAtMs: number }

/** true se este é o primeiro recarregamento de recuperação da janela (e já o registra). */
export function claimRecoveryReload(storage: Storage = sessionStorage, now = Date.now()): boolean {
  try {
    const at = Number(storage.getItem(RELOAD_KEY))
    if (at && now - at < RECOVERY_RELOAD_WINDOW_MS) return false
    storage.setItem(RELOAD_KEY, String(now))
    return true
  } catch { return false }
}
/** Houve recarregamento de recuperação há pouco? Então a abertura espera o resultado real da renovação. */
export function recentRecoveryReload(storage: Storage = sessionStorage, now = Date.now()): boolean {
  try {
    const at = Number(storage.getItem(RELOAD_KEY))
    return !!at && now - at < RECOVERY_RELOAD_WINDOW_MS
  } catch { return false }
}

const frozen = shallowRef<FrozenIdentity | null>(null)
/** Quem é o dono da cópia mostrada (null fora do modo). */
export const readOnlyIdentity = readonly(frozen)
/** Telas e botões de gravação consultam esta flag. */
export const readOnlyOffline = computed(() => frozen.value !== null)

export function enterReadOnly(identity: FrozenIdentity) { frozen.value = identity }
export function leaveReadOnly() { frozen.value = null }

export class ReadOnlyError extends Error {
  constructor() { super(READ_ONLY_REASON) }
}
/** Barreira da gravação: nenhuma gravação nova entra na fila (nem é enviada) enquanto o modo vale. */
export function assertWritable() {
  if (frozen.value) throw new ReadOnlyError()
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Lê a sessão guardada no aparelho (valor cru do localStorage). Só devolve o dono se o formato for completo e coerente:
 * tokens presentes, expires_at numérico e `sub` do JWT igual ao user.id.
 */
export function readStoredIdentity(raw: string | null): FrozenIdentity | null {
  if (!raw) return null
  try {
    const saved = JSON.parse(raw) as { user?: { id?: unknown; email?: unknown }; access_token?: unknown; refresh_token?: unknown; expires_at?: unknown } | null
    const user = saved?.user
    if (typeof user?.id !== 'string' || !UUID.test(user.id)) return null
    if (typeof saved?.access_token !== 'string' || typeof saved.refresh_token !== 'string' || !saved.refresh_token) return null
    if (typeof saved.expires_at !== 'number' || !Number.isFinite(saved.expires_at)) return null
    if (jwtSub(saved.access_token) !== user.id) return null
    return { uid: user.id, email: typeof user.email === 'string' ? user.email : null, expiresAtMs: saved.expires_at * 1000 }
  } catch {
    return null
  }
}

export type StartupInput = {
  /** Usuário da sessão válida lida na abertura (null = sem sessão utilizável). */
  sessionUid: string | null
  /** Dono da sessão vencida ainda guardada no aparelho (null = logout explícito ou nunca entrou). */
  stored: FrozenIdentity | null
  /** Sem rede: navigator offline ou refresh que falhou por falta de rede (não é 401/403). */
  networkDown: boolean
  /** Donos das linhas do cache de leitura neste aparelho (registro sem dono vem como string vazia). */
  cacheOwners: () => Promise<string[]>
  now?: number
}

/**
 * Decide, na abertura, se entra em modo só leitura. Só entra com sessão vencida guardada + sem rede + cache que é
 * inteiramente do mesmo uid. Qualquer dúvida (cache vazio, de outra conta ou ilegível) devolve null: segue o fluxo
 * normal, isto é, /entrar.
 */
export async function resolveReadOnlyStartup(input: StartupInput): Promise<FrozenIdentity | null> {
  if (input.sessionUid || !input.stored || !input.networkDown) return null
  // Passou do prazo máximo depois do vencimento: a cópia não é mais mostrada.
  if ((input.now ?? Date.now()) - input.stored.expiresAtMs > READ_ONLY_MAX_AGE_MS) return null
  try {
    const owners = await input.cacheOwners()
    return owners.length > 0 && owners.every((o) => !!o && o === input.stored?.uid) ? input.stored : null
  } catch {
    return null
  }
}

export type RecoveryOutcome = 'offline' | 'recovered' | 'switched' | 'login'

/**
 * Rede de volta: tenta renovar a sessão. "offline": ainda sem rede, fica como está. "recovered": mesmo usuário, sai do
 * modo e solta a fila. "switched": outra pessoa. "login": o servidor recusou (token inválido ou revogado) → /entrar.
 */
export async function probeRecovery(frozenUid: string, getSession: () => Promise<{ uid: string | null; networkError: boolean }>): Promise<RecoveryOutcome> {
  const { uid, networkError } = await getSession()
  if (uid) return uid === frozenUid ? 'recovered' : 'switched'
  return networkError ? 'offline' : 'login'
}
