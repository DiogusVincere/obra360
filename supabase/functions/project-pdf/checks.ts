// Regras puras do envio de PDF (testáveis sem Deno nem Supabase).

const decoder = new TextDecoder('latin1')

/**
 * PDF cortado (download interrompido) começa certo, mas não traz o fim. Leitores aceitam o %%EOF nos últimos 1024 bytes;
 * depois do último, só espaço ou NUL. Lixo depois dele é o sinal de uma revisão incremental cortada (ex.: assinatura
 * acrescentada): o leitor abriria a revisão anterior, sem a assinatura.
 * shortcut: não confere startxref nem a tabela xref; um corte exatamente no fim da revisão anterior não se distingue de
 * um PDF completo. Endurecer se aparecer PDF assim.
 */
export function pdfLooksComplete(bytes: ArrayBuffer) {
  const tail = decoder.decode(bytes.slice(-1024))
  const end = tail.lastIndexOf('%%EOF')
  return end >= 0 && /^[\s\0]*$/.test(tail.slice(end + 5))
}

type Document = {
  title?: string; category?: string; visible_to_client?: boolean; published_version_id?: string | null; archived_at?: string | null
}
type Version = { id: string; document_id: string; notes?: string | null; documents: Document | Document[] | null }
export type UploadRequest = {
  documentId: string; title: string; category: string; notes: string; visible: boolean; requireInternal: boolean
}

/**
 * Versão já gravada com o mesmo arquivo e o mesmo pedido (resposta perdida): mesmo documento, ou documento novo com o mesmo
 * título e categoria; mesmas observações e mesma publicação. Qualquer diferença grava de novo, para a mudança não se perder.
 * PDF que precisa ser interno nunca reaproveita documento publicado.
 */
export function sameUpload(versions: Version[] | null, request: UploadRequest) {
  return versions?.find((v) => {
    const doc = Array.isArray(v.documents) ? v.documents[0] : v.documents
    if (!doc || doc.archived_at) return false
    if (request.requireInternal && doc.visible_to_client) return false
    const target = request.documentId ? v.document_id === request.documentId.toLowerCase()
      : doc.title === request.title && doc.category === request.category
    return target && (v.notes ?? '') === request.notes && request.visible === (doc.published_version_id === v.id)
  }) ?? null
}

/** Pedido do envio como sameUpload o compara, a partir do formulário recebido (os campos chegam como texto). */
export function uploadRequest(form: { get(name: string): unknown } | null,
  fields: { documentId: string; title: string; category: string; notes: string }): UploadRequest {
  return { ...fields, visible: form?.get('visible') === 'true', requireInternal: form?.get('requireInternal') === 'true' }
}

const requestPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * Id do pedido gerado na tela (o mesmo enquanto o formulário não muda). Vazio: cliente antigo, que segue pela
 * comparação de conteúdo (sameUpload). Inválido: o envio é recusado.
 */
export function requestIdOf(form: { get(name: string): unknown } | null): string | null {
  const value = String(form?.get('requestId') ?? '').toLowerCase()
  if (!value) return ''
  return requestPattern.test(value) ? value : null
}
