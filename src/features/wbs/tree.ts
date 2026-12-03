// Montagem da árvore da EAP para exibição e participação normalizada dos irmãos (US-10).
export type TreeInput = {
  id: string; parent_id: string | null; position: number; weight: number | string; active: boolean
  op_status?: string | null
}
export type TreeItem<T extends TreeInput> = { node: T; depth: number; children: TreeItem<T>[]; share: number | null }

// Mesma regra do cálculo no banco: cancelado e N/A saem do denominador.
const counts = (s: TreeInput) => s.active && s.op_status !== 'cancelled' && s.op_status !== 'not_applicable'

/** Participação de cada irmão que conta no pai, em %. Todos com peso 0 → partes iguais. Inativo, cancelado, N/A → null. */
export function siblingShares<T extends TreeInput>(siblings: T[]): Map<string, number | null> {
  const active = siblings.filter(counts)
  const total = active.reduce((acc, s) => acc + Number(s.weight), 0)
  const shares = new Map<string, number | null>()
  for (const s of siblings) {
    if (!counts(s)) shares.set(s.id, null)
    else shares.set(s.id, total === 0 ? 100 / active.length : (Number(s.weight) / total) * 100)
  }
  return shares
}

/** Árvore ordenada por posição; nós cujo pai não veio na lista ficam na raiz. */
export function buildTree<T extends TreeInput>(nodes: T[]): TreeItem<T>[] {
  const ids = new Set(nodes.map((n) => n.id))
  const byParent = new Map<string | null, T[]>()
  for (const n of nodes) {
    const key = n.parent_id !== null && ids.has(n.parent_id) ? n.parent_id : null
    byParent.set(key, [...(byParent.get(key) ?? []), n])
  }
  const walk = (parent: string | null, depth: number): TreeItem<T>[] => {
    const list = [...(byParent.get(parent) ?? [])].sort((a, b) => a.position - b.position)
    const shares = siblingShares(list)
    return list.map((node) => ({ node, depth, share: shares.get(node.id) ?? null, children: walk(node.id, depth + 1) }))
  }
  return walk(null, 0)
}

/** Lista plana na ordem de exibição (pré-ordem). */
export function flatten<T extends TreeInput>(items: TreeItem<T>[]): TreeItem<T>[] {
  return items.flatMap((i) => [i, ...flatten(i.children)])
}
