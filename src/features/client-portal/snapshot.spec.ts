import { describe, expect, it } from 'vitest'
import {
  unpublishedByGroup,
  buildPortalWbsTree,
  filterPortalWbsTree,
  groupIncludesUnpublished,
  parsePublishedSnapshot,
  summarizeSnapshotServices,
  topLevelGroups,
} from './snapshot'

const DEMO_SNAPSHOT_JSON = {
  taken_at: '2026-11-28T23:00:00Z',
  published_at: '2026-11-28T23:05:00Z',
  physical: 44,
  validated: 25,
  nodes: [
    {
      id: 'g-1',
      parent_id: null,
      kind: 'group',
      name: 'Infraestrutura (DEMONSTRATIVO)',
      position: 1,
      op_status: null,
      physical: 100,
      validated: 100,
      is_hidden_work: false,
      requires_inspection: false,
      photo_count: 0,
    },
    {
      id: 's-1',
      parent_id: 'g-1',
      kind: 'service',
      name: 'Estacas escavadas (DEMONSTRATIVO)',
      position: 1,
      op_status: 'finished',
      physical: 100,
      validated: 100,
      is_hidden_work: true,
      requires_inspection: true,
      photo_count: 2,
    },
    {
      id: 'g-2',
      parent_id: null,
      kind: 'group',
      name: 'Alvenaria (DEMONSTRATIVO)',
      position: 2,
      op_status: null,
      physical: 60,
      validated: 0,
      is_hidden_work: false,
      requires_inspection: false,
      photo_count: 0,
    },
    {
      id: 's-2',
      parent_id: 'g-2',
      kind: 'service',
      name: 'Paredes externas (DEMONSTRATIVO)',
      position: 1,
      op_status: 'in_progress',
      physical: 60,
      validated: 0,
      is_hidden_work: false,
      requires_inspection: false,
      photo_count: 1,
    },
    {
      id: 's-3',
      parent_id: 'g-2',
      kind: 'service',
      name: 'Paredes internas (DEMONSTRATIVO)',
      position: 2,
      op_status: 'finished',
      physical: 100,
      validated: 100,
      is_hidden_work: false,
      requires_inspection: false,
      photo_count: 0,
    },
  ],
}

describe('snapshot publicado do portal do cliente', () => {
  it('interpreta snapshot publicado e ignora payloads inválidos', () => {
    expect(parsePublishedSnapshot(null)).toBeNull()
    expect(parsePublishedSnapshot({})).toBeNull()
    const snap = parsePublishedSnapshot(DEMO_SNAPSHOT_JSON)
    expect(snap).not.toBeNull()
    expect(snap?.physical).toBe(44)
    expect(snap?.validated).toBe(25)
    expect(snap?.nodes).toHaveLength(5)
  })

  it('monta árvore hierárquica com contagens por grupo', () => {
    const snap = parsePublishedSnapshot(DEMO_SNAPSHOT_JSON)!
    const tree = buildPortalWbsTree(snap.nodes)
    expect(tree).toHaveLength(2)
    expect(tree[0]?.node.id).toBe('g-1')
    expect(tree[0]?.serviceCount).toBe(1)
    expect(tree[0]?.completedCount).toBe(1)
    expect(tree[1]?.node.id).toBe('g-2')
    expect(tree[1]?.serviceCount).toBe(2)
    expect(tree[1]?.completedCount).toBe(1)
  })

  it('sinaliza grupo cujo percentual inclui serviços não publicados', () => {
    const snap = parsePublishedSnapshot(DEMO_SNAPSHOT_JSON)!
    const tree = buildPortalWbsTree(snap.nodes)
    expect(tree.map((t) => t.includesUnpublished)).toEqual([false, false])
    const [g1, g2] = tree
    expect(groupIncludesUnpublished(50, g1!.children)).toBe(true)
    expect(groupIncludesUnpublished(100, g1!.children)).toBe(false)
    expect(groupIncludesUnpublished(80, g2!.children)).toBe(false)
    expect(groupIncludesUnpublished(null, g1!.children)).toBe(false)
  })

  it('filtra serviços por situação e por serviços ocultos', () => {
    const snap = parsePublishedSnapshot(DEMO_SNAPSHOT_JSON)!
    const tree = buildPortalWbsTree(snap.nodes)

    const hidden = filterPortalWbsTree(tree, 'hidden')
    expect(hidden).toHaveLength(1)
    expect(hidden[0]?.children.map((c) => c.node.id)).toEqual(['s-1'])

    const validated = filterPortalWbsTree(tree, 'validated')
    expect(validated).toHaveLength(1)
    expect(validated[0]?.children.map((c) => c.node.id)).toEqual(['s-1'])

    const done = filterPortalWbsTree(tree, 'done')
    expect(done).toHaveLength(2)
    expect(done[1]?.children.map((c) => c.node.id)).toEqual(['s-3'])

    const progress = filterPortalWbsTree(tree, 'progress')
    expect(progress).toHaveLength(1)
    expect(progress[0]?.children.map((c) => c.node.id)).toEqual(['s-2'])
  })

  it('resume serviços validados separadamente dos concluídos e lista grupos raiz', () => {
    const snap = parsePublishedSnapshot(DEMO_SNAPSHOT_JSON)!
    expect(summarizeSnapshotServices(snap.nodes)).toEqual({ total: 3, validated: 1, completed: 2 })
    expect(topLevelGroups(snap.nodes)).toEqual([
      { id: 'g-1', name: 'Infraestrutura (DEMONSTRATIVO)', physical: 100 },
      { id: 'g-2', name: 'Alvenaria (DEMONSTRATIVO)', physical: 60 },
    ])
  })
  it('resumo usa a mesma marca de não publicados da aba Etapas', () => {
    const snap = parsePublishedSnapshot(DEMO_SNAPSHOT_JSON)!
    const tree = buildPortalWbsTree(snap.nodes)
    const flags = unpublishedByGroup(tree)
    for (const item of tree) expect(flags.get(item.node.id)).toBe(item.includesUnpublished)
  })
})
