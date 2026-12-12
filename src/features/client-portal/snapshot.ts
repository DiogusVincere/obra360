// Leitura e organização da árvore do último progress_snapshot publicado (nunca cálculo ao vivo).
import type { Json } from '@/shared/types/database'
import { serviceStatusDisplay, type ServiceStatusKey } from './labels'

export type PublishedNode = {
  id: string
  parent_id: string | null
  kind: 'group' | 'service'
  name: string
  position: number
  op_status: string | null
  physical: number | null
  validated: number | null
  is_hidden_work: boolean
  requires_inspection: boolean
  photo_count: number
}

export type PublishedSnapshot = {
  taken_at: string
  published_at: string
  physical: number | null
  validated: number | null
  nodes: PublishedNode[]
}

export type PortalWbsTreeItem = {
  node: PublishedNode
  children: PortalWbsTreeItem[]
  /** Total de serviços descendentes visíveis (incluindo o próprio se for serviço). */
  serviceCount: number
  /** Serviços concluídos ou validados neste ramo. */
  completedCount: number
  /**
   * Grupo cujo percentual não é explicado só pelos serviços exibidos: o avanço do grupo vem do cálculo
   * completo da EAP e inclui serviços ainda não publicados ao cliente (contam no percentual).
   */
  includesUnpublished: boolean
}

export type WbsFilterKey = 'all' | 'progress' | 'done' | 'validated' | 'hidden'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function parseNode(raw: unknown): PublishedNode | null {
  if (!isRecord(raw)) return null
  const id = typeof raw.id === 'string' ? raw.id : null
  const kind = raw.kind === 'group' || raw.kind === 'service' ? raw.kind : null
  const name = typeof raw.name === 'string' ? raw.name : null
  if (!id || !kind || !name) return null
  return {
    id,
    parent_id: typeof raw.parent_id === 'string' ? raw.parent_id : null,
    kind,
    name,
    position: typeof raw.position === 'number' && Number.isFinite(raw.position) ? raw.position : 0,
    op_status: typeof raw.op_status === 'string' ? raw.op_status : null,
    physical: asNumberOrNull(raw.physical),
    validated: asNumberOrNull(raw.validated),
    is_hidden_work: raw.is_hidden_work === true,
    requires_inspection: raw.requires_inspection === true,
    photo_count: typeof raw.photo_count === 'number' && Number.isFinite(raw.photo_count) ? raw.photo_count : 0,
  }
}

export function parsePublishedSnapshot(raw: Json | null | undefined): PublishedSnapshot | null {
  if (!isRecord(raw)) return null
  const takenAt = typeof raw.taken_at === 'string' ? raw.taken_at : null
  const publishedAt = typeof raw.published_at === 'string' ? raw.published_at : null
  if (!takenAt || !publishedAt) return null
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : []
  const nodes = rawNodes.map(parseNode).filter((n): n is PublishedNode => n !== null)
  return {
    taken_at: takenAt,
    published_at: publishedAt,
    physical: asNumberOrNull(raw.physical),
    validated: asNumberOrNull(raw.validated),
    nodes,
  }
}

function collectServicePhysical(items: PortalWbsTreeItem[], out: number[]): void {
  for (const item of items) {
    if (item.node.kind === 'service') out.push(item.node.physical ?? 0)
    else collectServicePhysical(item.children, out)
  }
}

/**
 * O percentual do grupo é uma média ponderada de todos os serviços ativos. Se ele fica fora da faixa
 * (mínimo..máximo) dos serviços exibidos, há serviços não publicados ao cliente entrando na conta.
 */
export function groupIncludesUnpublished(groupPhysical: number | null, children: PortalWbsTreeItem[]): boolean {
  if (groupPhysical === null) return false
  const values: number[] = []
  collectServicePhysical(children, values)
  if (values.length === 0) return false
  const tolerance = 0.5
  return groupPhysical < Math.min(...values) - tolerance || groupPhysical > Math.max(...values) + tolerance
}

export function buildPortalWbsTree(nodes: PublishedNode[]): PortalWbsTreeItem[] {
  const ids = new Set(nodes.map((n) => n.id))
  const byParent = new Map<string | null, PublishedNode[]>()
  for (const node of nodes) {
    const parentKey = node.parent_id !== null && ids.has(node.parent_id) ? node.parent_id : null
    const siblings = byParent.get(parentKey)
    if (siblings) siblings.push(node)
    else byParent.set(parentKey, [node])
  }

  const walk = (parentId: string | null): PortalWbsTreeItem[] => {
    const siblings = [...(byParent.get(parentId) ?? [])].sort((a, b) => a.position - b.position)
    return siblings.map((node) => {
      const children = walk(node.id)
      if (node.kind === 'service') {
        const status = serviceStatusDisplay(node)
        const isDone = status.key === 'done' || status.key === 'validated'
        return { node, children: [], serviceCount: 1, completedCount: isDone ? 1 : 0, includesUnpublished: false }
      }
      const serviceCount = children.reduce((acc, child) => acc + child.serviceCount, 0)
      const completedCount = children.reduce((acc, child) => acc + child.completedCount, 0)
      return {
        node,
        children,
        serviceCount,
        completedCount,
        includesUnpublished: groupIncludesUnpublished(node.physical, children),
      }
    })
  }

  return walk(null)
}

export function matchesWbsFilter(node: PublishedNode, filter: WbsFilterKey): boolean {
  if (filter === 'all') return true
  if (node.kind !== 'service') return false
  if (filter === 'hidden') return node.is_hidden_work
  const statusKey: ServiceStatusKey = serviceStatusDisplay(node).key
  if (filter === 'progress') return statusKey === 'progress' || statusKey === 'awaiting'
  if (filter === 'done') return statusKey === 'done' || statusKey === 'validated'
  if (filter === 'validated') return statusKey === 'validated'
  return true
}

export function filterPortalWbsTree(items: PortalWbsTreeItem[], filter: WbsFilterKey): PortalWbsTreeItem[] {
  if (filter === 'all') return items
  const result: PortalWbsTreeItem[] = []
  for (const item of items) {
    if (item.node.kind === 'service') {
      if (matchesWbsFilter(item.node, filter)) result.push(item)
      continue
    }
    const filteredChildren = filterPortalWbsTree(item.children, filter)
    if (filteredChildren.length > 0) {
      const serviceCount = filteredChildren.reduce((acc, child) => acc + child.serviceCount, 0)
      const completedCount = filteredChildren.reduce((acc, child) => acc + child.completedCount, 0)
      result.push({
        node: item.node,
        children: filteredChildren,
        serviceCount,
        completedCount,
        includesUnpublished: item.includesUnpublished,
      })
    }
  }
  return result
}

export function summarizeSnapshotServices(nodes: PublishedNode[]): {
  total: number
  validated: number
  completed: number
} {
  let total = 0
  let validated = 0
  let completed = 0
  for (const node of nodes) {
    if (node.kind !== 'service') continue
    total += 1
    const status = serviceStatusDisplay(node).key
    if (status === 'validated') {
      validated += 1
      completed += 1
    } else if (status === 'done') {
      completed += 1
    }
  }
  return { total, validated, completed }
}

export function topLevelGroups(nodes: PublishedNode[]): Array<{ id: string; name: string; physical: number | null }> {
  const ids = new Set(nodes.map((n) => n.id))
  return nodes
    .filter((n) => n.kind === 'group' && (n.parent_id === null || !ids.has(n.parent_id)))
    .sort((a, b) => a.position - b.position)
    .map((n) => ({ id: n.id, name: n.name, physical: n.physical }))
}

/** Mapa id do grupo -> percentual inclui serviços ainda não publicados (para o resumo do portal). */
export function unpublishedByGroup(tree: PortalWbsTreeItem[]): Map<string, boolean> {
  const map = new Map<string, boolean>()
  const walk = (items: PortalWbsTreeItem[]) => {
    for (const item of items) {
      if (item.children.length) map.set(item.node.id, item.includesUnpublished)
      walk(item.children)
    }
  }
  walk(tree)
  return map
}
