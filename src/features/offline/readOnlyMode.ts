// Modo "só leitura" (decisão do produto, ADR-0003): sem rede E com o login vencido, o app mostra a cópia do aparelho
// do último usuário em vez de mandar para /entrar. Nada é gravado, enviado nem apagado nesse modo; quem comanda a
// saída é a volta da rede (ver `probeRecovery`). Telas consultam `readOnlyOffline`; o `cachedRead` não muda.
import { computed, readonly, shallowRef } from 'vue'
import { jwtSub, jwtTimes } from '@/services/pinnedUser'

export const READ_ONLY_BANNER = 'Sem conexão e com o login vencido. Você está vendo a cópia deste aparelho, só para leitura. '
  + 'Conecte-se e entre de novo para registrar.'
export const READ_ONLY_CHECKING = 'Verificando conexão… Você está vendo a cópia deste aparelho, só para leitura.'
export const READ_ONLY_REASON = 'Somente leitura: sem conexão e com o login vencido.'

/** Depois de tanto tempo do vencimento da sessão, a cópia não abre mais em modo só leitura (aparelho compartilhado). */
export const READ_ONLY_MAX_AGE_MS = 7 * 24 * 60 * 60_000
/** Mesma margem de expiração do supabase-js (EXPIRY_MARGIN_MS): ele já tenta renovar nesse intervalo. */
export const EXPIRY_MARGIN_MS = 90_000
/** No máximo um recarregamento de recuperação por aba dentro desta janela (evita laço com rede lenta ou relógio errado). */
export const RECOVERY_RELOAD_WINDOW_MS = 2 * 60_000
const RELOAD_KEY = 'obra360.readOnlyReload'

export type FrozenIdentity = { uid: string; email: string | null; expiresAtMs: number; iatMs: number | null }

/** true se este é o primeiro recarregamento de recuperação da janela (e já o registra). */
export function claimRecoveryReload(storage: Storage = sessionStorage, now = Date.now()): boolean {
  try {
    const at = Number(storage.getItem(RELOAD_KEY))
    if (at && now - at < RECOVERY_RELOAD_WINDOW_MS) return false
    storage.setItem(RELOAD_KEY, String(now))
    return true
  } catch { return true } // sem sessionStorage a recuperação conclui sem o marcador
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
export function leaveReadOnly() { frozen.value = null; checking.value = false }

// "Verificando conexão…": a cópia já aparece (só leitura) enquanto a renovação da sessão ainda não respondeu.
const checking = shallowRef(false)
export const readOnlyChecking = readonly(checking)
export function setReadOnlyChecking(value: boolean) { checking.value = value }

// Trava de gravação sem modo só leitura: a abertura começou sem confirmação do servidor e o JWT em mãos já venceu.
// Só um refresh confirmado pelo servidor (token novo, ainda válido) a solta; editar `expires_at` não adianta.
const locked = shallowRef(false)
export const writesBlocked = computed(() => frozen.value !== null || locked.value)
export function lockWrites() { locked.value = true }
export function unlockWrites() { locked.value = false }
/** O JWT ainda vale (com a margem do supabase-js)? Sem JWT legível, não vale. */
export function tokenIsFresh(accessToken: string | undefined | null, now = Date.now()): boolean {
  const t = accessToken ? jwtTimes(accessToken) : null
  return !!t && t.expMs - now > EXPIRY_MARGIN_MS
}
/** Relógio do aparelho antes do `iat` do JWT (ou token incoerente): não dá para confiar nos prazos. */
export function clockIncoherent(identity: { iatMs: number | null }, now = Date.now()): boolean {
  return identity.iatMs !== null && now < identity.iatMs
}
/** A cópia passou do prazo de exposição ou o relógio ficou incoerente: não pode mais ser mostrada. */
export function readOnlyExpired(identity: FrozenIdentity, now = Date.now()): boolean {
  return now - identity.expiresAtMs > READ_ONLY_MAX_AGE_MS || clockIncoherent(identity, now)
}

export class ReadOnlyError extends Error {
  constructor() { super(READ_ONLY_REASON) }
}
/** Barreira da gravação: nenhuma gravação nova entra na fila (nem é enviada) enquanto o modo vale. */
export function assertWritable() {
  if (writesBlocked.value) throw new ReadOnlyError()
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
    // O prazo vem do `exp` do próprio JWT; se o `expires_at` guardado divergir, a sessão foi mexida: recusa.
    const times = jwtTimes(saved.access_token)
    if (!times || Math.abs(times.expMs - saved.expires_at * 1000) > 60_000) return null
    return { uid: user.id, email: typeof user.email === 'string' ? user.email : null, expiresAtMs: times.expMs, iatMs: times.iatMs }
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
  if (readOnlyExpired(input.stored, input.now ?? Date.now())) return null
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
