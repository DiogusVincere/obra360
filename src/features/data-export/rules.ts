// Regras puras da tela de exportação (sem rede), testáveis sem configurar o Supabase.
export type ExportPart = { n: number; bytes: number; sha256: string; files: number }
export type ExportState = 'queued' | 'running' | 'ready' | 'expired' | 'failed'

export const stateLabels: Record<ExportState, string> = {
  queued: 'Na fila',
  running: 'Em preparo',
  ready: 'Pronta para baixar',
  expired: 'Link vencido',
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
