/** Tempo (ms) que um aviso de sucesso fica na tela antes de sumir sozinho. */
export const NOTICE_MS = 6000

/**
 * Resumo de peso de um item na lista da EAP. Quando todos os irmãos que contam têm peso 0, o banco usa média simples
 * (partes iguais): mostrar "peso 0 (8,33% do nível)" confunde, então diz só "média simples".
 * share: participação % no nível (null = item fora do cálculo).
 */
export function weightSummary(weight: number | string, share: number | null, format: (v: number) => string): string {
  const w = Number(weight)
  if (w === 0 && share !== null && share > 0) return 'média simples'
  return `peso ${format(w)}${share !== null ? ` (${format(share)}% do nível)` : ''}`
}
