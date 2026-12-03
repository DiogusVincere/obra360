import { describe, expect, it } from 'vitest'
import { buildTree, flatten, inactiveChain, orderedSiblings, siblingShares, subtreeIds } from './tree'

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

describe('achados da G-03 na árvore', () => {
  it('grupo sem filho contado fica fora do denominador', () => {
    const tree = buildTree([n('g', null, 1, 50), n('s', null, 2, 50)], (x) => x.id !== 'g')
    expect(tree.find((i) => i.node.id === 's')?.share).toBe(100)
    expect(tree.find((i) => i.node.id === 'g')?.share).toBeNull()
  })
  it('peso zero com irmão N/A: o que conta fica com 100%', () => {
    const shares = siblingShares([
      { ...n('a', null, 1, 0), op_status: 'in_progress' },
      { ...n('b', null, 2, 50), op_status: 'not_applicable' },
    ])
    expect(shares.get('a')).toBe(100)
    expect(shares.get('b')).toBeNull()
  })
  it('filho de grupo inativo fica inativo na cadeia', () => {
    const nodes = [n('g', null, 1, 1, false), n('s', 'g', 1, 1), n('t', null, 2, 1)]
    expect([...inactiveChain(nodes)].sort()).toEqual(['g', 's'])
  })
  it('irmãos em ordem e subárvore para mover', () => {
    const nodes = [n('b', null, 2, 1), n('a', null, 1, 1), n('c', 'a', 1, 1), n('d', 'c', 1, 1)]
    expect(orderedSiblings(nodes, nodes[0]!).map((x) => x.id)).toEqual(['a', 'b'])
    expect([...subtreeIds(nodes, 'a')].sort()).toEqual(['a', 'c', 'd'])
  })
})
