// Limites da exportação, em funções puras (testáveis sem Deno nem Supabase).

/** Mensagem pensada para a pessoa: vai para a exportação marcada como falha em vez do texto genérico. */
export class UserFacingError extends Error {}

const DEFAULT_PART_MB = 90

/** Tamanho máximo da parte de dados, em bytes. `DATA_EXPORT_MAX_PART_MB` baixa o limite (ex.: 50 no plano gratuito do Storage). */
export function partLimitBytes(raw: string | undefined): number {
  const mb = Number(raw?.trim())
  return (Number.isInteger(mb) && mb >= 1 && mb <= DEFAULT_PART_MB ? mb : DEFAULT_PART_MB) * 1024 * 1024
}

export function partTooLarge(limitBytes: number) {
  return new UserFacingError(`A parte de dados da exportação passou de ${Math.round(limitBytes / 1048576)} MB, o limite do armazenamento. Fale com o suporte.`)
}

/** O armazenamento recusou o arquivo por tamanho (plano gratuito: 50 MB)? Devolve a mensagem clara; senão, null. */
export function uploadSizeFailure(error: { message?: string; statusCode?: string | number; status?: number } | null) {
  const status = Number(error?.statusCode ?? error?.status)
  if (status === 413 || /exceeded the maximum allowed size|payload too large/i.test(error?.message ?? '')) {
    return new UserFacingError('O armazenamento recusou a parte da exportação por tamanho. O plano atual limita cada arquivo; fale com o suporte.')
  }
  return null
}

/**
 * Linha que sai da parte de dados porque o arquivo dela ficou fora do corte do início do processamento: anexo concluído
 * depois do início, ou relatório com PDF que não está na lista de arquivos (data_export_files, finalizado depois do início).
 * O ZIP não lista registro sem o arquivo; ele entra na próxima exportação.
 * shortcut: o JS compara em milissegundos e o banco em microssegundos; anexo concluído no mesmo milissegundo do início
 * pode ficar sem o arquivo. Aceito: janela de 1 ms.
 */
function lateRow(table: string, row: Record<string, unknown>, startedAt: number, reportIds: ReadonlySet<string>) {
  if (table === 'attachments') return typeof row.uploaded_at === 'string' && Date.parse(row.uploaded_at) > startedAt
  if (table === 'report_snapshots') return row.pdf_sha256 != null && !reportIds.has(String(row.id))
  return false
}

/** Início do processamento em milissegundos; sem ele não há corte, e a exportação para. */
export function cutInstant(startedAt: unknown) {
  const at = typeof startedAt === 'string' ? Date.parse(startedAt) : NaN
  if (!Number.isFinite(at)) throw new Error('Exportação sem início de processamento')
  return at
}

type FileRow = { attachment_id: string; variant: string }

/**
 * Separa a lista de data_export_files: os arquivos a empacotar, os relatórios finalizados até o início (ficam nos dados) e,
 * entre eles, os que estão sem o PDF no Storage (o manifest diz que falta, o registro não some).
 */
export function reportCut<T extends FileRow>(files: T[]) {
  const missingPdf = files.filter((file) => file.variant === 'report_missing').map((file) => file.attachment_id)
  const reportIds = new Set(files.filter((file) => file.variant === 'report').map((file) => file.attachment_id))
  for (const id of missingPdf) reportIds.add(id)
  return { packed: files.filter((file) => file.variant !== 'report_missing'), reportIds, missingPdf }
}

/** Uma página da parte de dados sem as linhas cortadas no início do processamento, e quantas saíram. */
export function cutPage(table: string, page: Record<string, unknown>[], startedAt: number, reportIds: ReadonlySet<string>) {
  const kept = page.filter((row) => !lateRow(table, row, startedAt, reportIds))
  return { kept, late: page.length - kept.length }
}
