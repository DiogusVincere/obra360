// Formatação pt-BR. Armazenamento em UTC; exibição em America/Sao_Paulo (AGENTS.md §6).
const TZ = 'America/Sao_Paulo'

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value))
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(value))
}

export function formatBRL(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value))
}

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, '')
}

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador',
  engineer: 'Engenheiro(a) / RT',
  collaborator: 'Colaborador(a)',
  client: 'Cliente',
}
