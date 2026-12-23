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
 * Anexo concluído depois do início do processamento: os arquivos (data_export_files) são cortados nesse instante, então
 * o registro também sai, para o ZIP não listar foto sem o arquivo.
 * shortcut: o JS compara em milissegundos e o banco em microssegundos; anexo concluído no mesmo milissegundo do início
 * pode ficar sem o arquivo. Aceito: janela de 1 ms.
 */
export function uploadedAfter(row: Record<string, unknown>, startedAt: string) {
  return typeof row.uploaded_at === 'string' && Date.parse(row.uploaded_at) > Date.parse(startedAt)
}
