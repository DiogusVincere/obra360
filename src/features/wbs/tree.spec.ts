import { describe, expect, it } from 'vitest'
import { buildTree, flatten, siblingShares } from './tree'

const n = (id: string, parent_id: string | null, position: number, weight: number, active = true) =>
  ({ id, parent_id, position, weight, active })

describe('participação normalizada entre irmãos (US-10)', () => {
  it('pesos 20/25/15/10/10/20 viram percentuais', () => {
    const shares = siblingShares([n('a', null, 1, 20), n('b', null, 2, 25), n('c', null, 3, 15)])
    expect(shares.get('a')).toBeCloseTo(33.333, 2)
    expect(shares.get('b')).toBeCloseTo(41.667, 2)
  })
  it('inativo não participa', () => {
    const shares = siblingShares([n('a', null, 1, 1), n('b', null, 2, 3, false)])
    expect(shares.get('a')).toBe(100)
    expect(shares.get('b')).toBeNull()
  })
  it('cancelado e N/A não entram no denominador', () => {
    const shares = siblingShares([
      { ...n('a', null, 1, 1), op_status: 'in_progress' },
      { ...n('b', null, 2, 1), op_status: 'cancelled' },
      { ...n('c', null, 3, 1), op_status: 'not_applicable' },
    ])
    expect(shares.get('a')).toBe(100)
    expect(shares.get('b')).toBeNull()
    expect(shares.get('c')).toBeNull()
  })
  it('todos com peso zero: partes iguais', () => {
    const shares = siblingShares([n('a', null, 1, 0), n('b', null, 2, 0)])
    expect(shares.get('a')).toBe(50)
  })
})

describe('árvore', () => {
  const tree = buildTree([n('s2', 'g', 2, 1), n('g', null, 1, 1), n('s1', 'g', 1, 1), n('r', null, 2, 1)])
  it('ordena por posição e calcula profundidade', () => {
    expect(flatten(tree).map((i) => `${i.node.id}:${i.depth}`)).toEqual(['g:0', 's1:1', 's2:1', 'r:0'])
  })
  it('pai ausente vai para a raiz', () => {
    expect(buildTree([n('x', 'sumiu', 1, 1)])[0]?.node.id).toBe('x')
  })
})
