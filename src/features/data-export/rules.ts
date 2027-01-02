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

// Como request_data_export: pedido que não começou em 10 min, ou preparo sem sinal há 15 min (reserva de 5 min vencida há
// 10; cada renovação atualiza updated_at), foi abandonado. O banco o marca como falha no próximo pedido.
const STALE_QUEUED_MS = 10 * 60_000
const STALE_RUNNING_MS = 15 * 60_000

/**
 * Estado exibido: pronta com prazo vencido já conta como vencida, mesmo antes da limpeza no servidor; abandonada conta
 * como falha, senão "Exportação em andamento" travaria o botão para sempre.
 */
export function exportState(row: { status: 'requested' | 'running' | 'ready' | 'expired' | 'failed'; expires_at: string | null;
  created_at: string; updated_at: string }, now = Date.now()): ExportState {
  if (row.status === 'requested') return now - Date.parse(row.created_at) > STALE_QUEUED_MS ? 'failed' : 'queued'
  if (row.status === 'running') return now - Date.parse(row.updated_at) > STALE_RUNNING_MS ? 'failed' : 'running'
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
  // Motivo escrito para a pessoa pela função (UserFacingError, limits.ts): repetir não resolve, então vai como está.
  if (message && /^(A parte de dados da exportação passou de|O armazenamento recusou a parte)/.test(message)) return message
  if (message?.includes('interrompido')) {
    return 'O preparo foi interrompido antes de terminar. Solicite uma nova exportação.'
  }
  return 'Não conseguimos preparar o arquivo. Solicite uma nova exportação em alguns minutos; se o problema continuar, fale com o suporte.'
}

/** Aviso da exportação pronta em que o registro existe, mas o arquivo não estava guardado (o manifest lista cada um). */
export function missingFilesText(count: number): string {
  const what = count === 1 ? '1 arquivo registrado não foi encontrado' : `${count.toLocaleString('pt-BR')} arquivos registrados não foram encontrados`
  return `${what} no armazenamento e não ${count === 1 ? 'está' : 'estão'} nesta cópia. A lista está no manifest.json. Fale com o suporte.`
}
