// Limites da exportação, em funções puras (testáveis sem Deno nem Supabase).

/** Mensagem pensada para a pessoa: vai para a exportação marcada como falha em vez do texto genérico. */
export class UserFacingError extends Error {}

// Padrão abaixo dos 50 MB por arquivo do Storage gratuito (conferir na data); o bucket aceita até 100 MB.
const DEFAULT_PART_MB = 45
const MAX_PART_MB = 90

/** Tamanho máximo da parte de dados, em bytes. `DATA_EXPORT_MAX_PART_MB` (1 a 90) troca o padrão; plano pago pode subir. */
export function partLimitBytes(raw: string | undefined): number {
  const mb = Number(raw?.trim())
  return (Number.isInteger(mb) && mb >= 1 && mb <= MAX_PART_MB ? mb : DEFAULT_PART_MB) * 1024 * 1024
}

export function partTooLarge(limitBytes: number) {
  return new UserFacingError(`A parte de dados da exportação passou de ${Math.round(limitBytes / 1048576)} MB, o limite do armazenamento. Fale com o suporte.`)
}

/** Validade máxima, em segundos, de cada link assinado de uma parte do ZIP (o arquivo em si fica 24 h). */
export const LINK_TTL_S = 120

/** Validade do link de uma parte: no máximo `LINK_TTL_S` e nunca além do vencimento do ZIP (`remainingSeconds`). */
export const linkTtlSeconds = (remainingSeconds: number) => Math.min(remainingSeconds, LINK_TTL_S)

/** O armazenamento recusou o arquivo por tamanho (plano gratuito: 50 MB)? Devolve a mensagem clara; senão, null. */
export function uploadSizeFailure(error: { message?: string; statusCode?: string | number; status?: number } | null) {
  const status = Number(error?.statusCode ?? error?.status)
  if (status === 413 || /exceeded the maximum allowed size|payload too large/i.test(error?.message ?? '')) {
    return new UserFacingError('O armazenamento recusou a parte da exportação por tamanho. O plano atual limita cada arquivo; fale com o suporte.')
  }
  return null
}

/** Início do processamento em milissegundos; sem ele não há corte, e a exportação para. */
export function cutInstant(startedAt: unknown) {
  const at = typeof startedAt === 'string' ? Date.parse(startedAt) : NaN
  if (!Number.isFinite(at)) throw new Error('Exportação sem início de processamento')
  return at
}

type PlanRow = { attachment_id: string; project_id: string; variant: string; object_key: string | null; total: number }

/**
 * Lê o plano fixo de data_export_files inteiro, página a página pela chave (attachment_id, variant), até vir página vazia.
 * A API corta cada resposta em max_rows: se a soma não bater com o total que o banco diz, a exportação falha em vez de
 * sair incompleta.
 */
export async function readPlan<T extends PlanRow>(page: (after: { id: string; variant: string } | null) => Promise<T[]>) {
  const rows: T[] = []
  let total = 0
  for (;;) {
    const last = rows[rows.length - 1]
    const next = await page(last ? { id: last.attachment_id, variant: last.variant } : null)
    if (!next.length) break
    total = next[0]!.total
    rows.push(...next)
  }
  if (rows.length !== total) throw new Error(`Lista de arquivos incompleta: ${rows.length} de ${total}`)
  return rows
}

/**
 * Separa o plano: os arquivos a empacotar e o que fica nos dados. Anexo concluído só fica se estiver no plano (linha
 * 'record'); relatório com PDF só fica se estiver no plano ('report', ou 'report_missing'). Assim registro e arquivo saem
 * juntos, e o que entrou depois vai na próxima exportação. As variantes '…_missing' são arquivos que o banco registra e o
 * Storage não tem: o manifest lista cada um.
 */
export function planCut<T extends PlanRow>(plan: T[]) {
  const ids = (variants: string[]) => new Set(plan.filter((row) => variants.includes(row.variant)).map((row) => row.attachment_id))
  return {
    packed: plan.filter((row) => row.object_key !== null),
    attachmentIds: ids(['record']),
    reportIds: ids(['report', 'report_missing']),
    missingPdf: [...ids(['report_missing'])],
    missingRdo: [...ids(['rdo_missing'])],
    missingFiles: plan.filter((row) => /^(display|thumb|original)_missing$/.test(row.variant))
      .map((row) => ({ anexo: row.attachment_id, obra: row.project_id, variante: row.variant.replace('_missing', '') })),
  }
}
export type Cut = Pick<ReturnType<typeof planCut>, 'attachmentIds' | 'reportIds'>

/** Uma página da parte de dados sem as linhas fora do plano, e quantas saíram. */
export function cutPage(table: string, page: Record<string, unknown>[], cut: Cut) {
  const out = (row: Record<string, unknown>) =>
    (table === 'attachments' && row.upload_status === 'complete' && !cut.attachmentIds.has(String(row.id)))
    || (table === 'report_snapshots' && row.pdf_sha256 != null && !cut.reportIds.has(String(row.id)))
  const kept = page.filter((row) => !out(row))
  return { kept, late: page.length - kept.length }
}

/**
 * Referências a anexo que o ZIP não tem: linha gravada depois do plano (PDF, vínculo de foto) que aponta para um anexo
 * cortado. A linha fica (cortá-la abriria outra referência órfã em cadeia, como documents.published_version_id) e o
 * manifest lista os anexos citados, que entram na próxima exportação. Chame com cada página já cortada, em qualquer ordem.
 * O estado continua de uma parte para a outra e só guarda o que está fora do plano (`planned`): `cited`, os citados, e
 * `loose`, os que saem nos dados mesmo assim (envio pendente).
 */
export function citations(planned: Set<string>, from: { cited: string[]; loose: string[] } = { cited: [], loose: [] }) {
  const cited = new Set(from.cited)
  const loose = new Set(from.loose)
  return {
    add(table: string, rows: Record<string, unknown>[]) {
      for (const row of rows) {
        if (table === 'attachments') {
          if (!planned.has(String(row.id))) loose.add(String(row.id))
          continue
        }
        for (const [key, value] of Object.entries(row)) {
          if (/(^|_)attachment_id$/.test(key) && typeof value === 'string' && !planned.has(value)) cited.add(value)
        }
      }
    },
    state: () => ({ cited: [...cited], loose: [...loose] }),
  }
}

export const citedForNext = ({ cited, loose }: { cited: string[]; loose: string[] }) =>
  cited.filter((id) => !loose.includes(id)).sort()
