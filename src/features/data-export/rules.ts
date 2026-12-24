// Regras puras da tela de exportação (sem rede), testáveis sem configurar o Supabase.
export type ExportPart = { n: number; bytes: number; sha256: string; files: number }
export type ExportState = 'queued' | 'running' | 'ready' | 'expired' | 'failed'

export const stateLabels: Record<ExportState, string> = {
  queued: 'Na fila',
  running: 'Em preparo',
  ready: 'Pronta para baixar',
  expired: 'Arquivo vencido (gere uma nova exportação)',
  failed: 'Falhou',
}

/** Estado exibido: pronta com prazo vencido já conta como vencida, mesmo antes da limpeza no servidor. */
export function exportState(row: { status: 'requested' | 'running' | 'ready' | 'expired' | 'failed'; expires_at: string | null }, now = Date.now()): ExportState {
  if (row.status === 'requested') return 'queued'
  if (row.status === 'ready') return Date.parse(row.expires_at ?? '') > now ? 'ready' : 'expired'
  return row.status
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('pt-BR')} KB`
  return `${(bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
}

/** Validade de cada link assinado (igual à Edge Function: 120 s). */
export const LINK_TTL_MS = 120_000

export function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
}

/** Texto leigo e com próximo passo para o motivo gravado da falha: o texto técnico do servidor nunca vai cru à tela. */
export function failureText(message: string | null): string {
  if (message?.includes('interrompido')) {
    return 'O preparo foi interrompido antes de terminar. Solicite uma nova exportação.'
  }
  return 'Não conseguimos preparar o arquivo. Solicite uma nova exportação em alguns minutos; se o problema continuar, fale com o suporte.'
}
