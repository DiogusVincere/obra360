// Regras de negócio de membros e perfil, fora dos componentes. A autorização real é do banco (RLS/RPC).

export const FULL_NAME_MIN = 2
export const FULL_NAME_MAX = 120

/** Nome completo: sem espaços nas pontas, de 2 a 120 caracteres. Devolve o nome limpo ou a mensagem de erro. */
export function validateFullName(raw: string): { ok: true; value: string } | { ok: false; message: string } {
  const value = raw.trim()
  if (value.length < FULL_NAME_MIN) return { ok: false, message: 'Informe o nome completo (mínimo de 2 caracteres).' }
  if (value.length > FULL_NAME_MAX) return { ok: false, message: 'O nome pode ter no máximo 120 caracteres.' }
  return { ok: true, value }
}

/** "Pode validar serviços" só existe para administrador e engenheiro; no convite de engenheiro vem marcado. */
export function canOfferValidate(role: string): boolean {
  return role === 'engineer' || role === 'admin'
}

export function defaultCanValidate(role: string): boolean {
  return role === 'engineer'
}

export const COUNCILS = ['CREA', 'CAU', 'CFT', 'CRT'] as const
export type Council = (typeof COUNCILS)[number]

export const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const

export type ProfileInput = { fullName: string; council: string; number: string; uf: string }

/** Conselho, número e UF andam juntos: todos preenchidos ou todos vazios. */
export function validateProfile(input: ProfileInput):
  | { ok: true; value: { full_name: string; professional_council: Council | null; council_number: string | null; council_uf: string | null } }
  | { ok: false; message: string } {
  const name = validateFullName(input.fullName)
  if (!name.ok) return name
  const number = input.number.trim()
  const filled = [input.council, number, input.uf].filter(Boolean).length
  if (filled !== 0 && filled !== 3) return { ok: false, message: 'Para informar o registro profissional, preencha conselho, número e UF.' }
  if (filled === 0) return { ok: true, value: { full_name: name.value, professional_council: null, council_number: null, council_uf: null } }
  if (!COUNCILS.includes(input.council as Council)) return { ok: false, message: 'Conselho inválido.' }
  if (!(UFS as readonly string[]).includes(input.uf)) return { ok: false, message: 'UF inválida.' }
  if (number.length > 30) return { ok: false, message: 'O número do registro é longo demais.' }
  return { ok: true, value: { full_name: name.value, professional_council: input.council as Council, council_number: number, council_uf: input.uf } }
}

/** Texto curto de validade do convite para a lista. */
export function inviteExpiryLabel(inv: { revoked_at: string | null; used_at: string | null; expires_at: string }, now: Date, format: (v: string) => string): string {
  if (inv.revoked_at) return 'Cancelado'
  if (inv.used_at) return 'Aceito'
  if (new Date(inv.expires_at) <= now) return 'Expirado'
  return `Válido até ${format(inv.expires_at)}`
}
