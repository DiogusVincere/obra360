// Regras puras do envio de PDF (testáveis sem Deno nem Supabase).

/**
 * PDF cortado (download interrompido) começa certo, mas não traz o fim; leitores aceitam o %%EOF nos últimos 1024 bytes.
 * shortcut: não confere startxref nem a tabela xref; um corte dentro de uma revisão incremental, com o %%EOF da revisão
 * anterior ainda nos últimos 1024 bytes, passa (o leitor abre a revisão anterior). Endurecer se aparecer PDF assim.
 */
export function pdfLooksComplete(bytes: ArrayBuffer) {
  return new TextDecoder('latin1').decode(bytes.slice(-1024)).includes('%%EOF')
}

type Version = { id: string; document_id: string; documents: { title?: string } | { title?: string }[] | null }

/** Versão já gravada com o mesmo arquivo para o mesmo destino: o mesmo documento ou, sem documento, um novo com o mesmo título. */
export function sameUpload(versions: Version[] | null, documentId: string, title: string) {
  const titleOf = (v: Version) => (Array.isArray(v.documents) ? v.documents[0] : v.documents)?.title
  return versions?.find((v) => documentId ? v.document_id === documentId.toLowerCase() : titleOf(v) === title) ?? null
}
