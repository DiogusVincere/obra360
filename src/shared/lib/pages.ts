/**
 * A API devolve no máximo 1000 linhas por consulta e corta o resto sem avisar. Lê página por página até vir uma
 * incompleta. Quem chama precisa de ordem estável e sem empate (termine com `.order('id')`), senão a linha
 * pode repetir ou faltar entre uma página e outra.
 */
export const PAGE_SIZE = 1000

type Page<T> = PromiseLike<{ data: T[] | null; error: unknown }>

export async function readAllPages<T>(
  fetchPage: (from: number, to: number) => Page<T>,
  signal?: AbortSignal,
  size = PAGE_SIZE,
): Promise<T[]> {
  const all: T[] = []
  for (;;) {
    signal?.throwIfAborted()
    const { data, error } = await fetchPage(all.length, all.length + size - 1)
    if (error) throw error
    const rows = data ?? []
    all.push(...rows)
    if (rows.length < size) return all
  }
}
