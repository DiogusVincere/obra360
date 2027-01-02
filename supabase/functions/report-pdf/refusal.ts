// Regras puras da geração do relatório (testáveis sem Deno nem Supabase).
import { friendlyMessage } from '../_shared/errors.ts'

/** UUID em maiúsculas (URL digitada) é o mesmo id: normaliza antes de validar e de montar o caminho no bucket. */
export function lowerIds<T>(input: T): T {
  const fields = input as Record<string, unknown> | null
  for (const field of ['orgId', 'projectId', 'reportId']) {
    if (typeof fields?.[field] === 'string') fields[field] = (fields[field] as string).toLowerCase()
  }
  return input
}

/**
 * Finalização recusada pelo banco (23514; ex.: foto ocultada durante a geração): o PDF guardado não vale mais e é apagado.
 * Se a remoção falhar, só registra: a finalização confere as fotos de novo, então o PDF preso nunca vira "pronto".
 * Devolve a mensagem a mostrar (só a da foto, que pede um novo relatório) ou null.
 */
export async function discardRefused(error: unknown, remove: () => Promise<{ error: unknown }>) {
  const failure = error as { code?: string; message?: string } | null
  if (failure?.code !== '23514') return { refused: false, message: null }
  const removal = await remove().catch((reason: unknown) => ({ error: reason }))
  if (removal.error) console.error('report-pdf: PDF recusado não foi apagado')
  const known = friendlyMessage(failure, '')
  return { refused: true, message: /foto/i.test(known) ? known : null }
}

/** O código da obra é interno: só sai no PDF que não vai ao cliente. */
export function sourceForAudience<T extends { code?: string }>(source: T, publish: boolean): T {
  return publish ? { ...source, code: '' } : source
}
