import { describe, expect, it } from 'vitest'
import {
  computeProgress, formatProgress, isCompleted, ProgressError, servicePercent, validateProgressChange,
  type WbsNode, type WbsService,
} from './progress'

// Fábricas de nós (DEMONSTRATIVO)
function svc(id: string, parentId: string | null, weight: number, percent: number, extra: Partial<WbsService> = {}): WbsService {
  return {
    id, parentId, kind: 'service', weight, active: true, measurementMethod: 'percent', percent,
    opStatus: percent >= 100 ? 'finished' : percent > 0 ? 'in_progress' : 'not_started',
    qualityStatus: 'not_applicable', requiresInspection: false, ...extra,
  }
}
function grp(id: string, parentId: string | null, weight: number, active = true): WbsNode {
  return { id, parentId, kind: 'group', weight, active }
}

describe('exemplo do prompt mestre §16.3 (US-13)', () => {
  const nodes: WbsNode[] = [
    svc('infra', null, 20, 100), svc('supra', null, 25, 60), svc('alv', null, 15, 40),
    svc('ele', null, 10, 20), svc('hid', null, 10, 10), svc('acab', null, 20, 0),
  ]
  it('obra mostra 44%', () => {
    expect(computeProgress(nodes).project.physical).toBe(44)
  })
  it('pesos relativos: mesmo resultado sem somar 100', () => {
    const half = nodes.map((n) => ({ ...n, weight: n.weight / 5 }))
    expect(computeProgress(half).project.physical).toBeCloseTo(44, 10)
  })
})

describe('N/A, cancelado e inativo saem do denominador', () => {
  it('não aplicável e cancelado não contam', () => {
    const r = computeProgress([
      svc('a', null, 50, 100),
      svc('b', null, 30, 0, { opStatus: 'not_applicable' }),
      svc('c', null, 20, 0, { opStatus: 'cancelled' }),
    ])
    expect(r.project.physical).toBe(100)
  })
  it('nó inativo não conta', () => {
    expect(computeProgress([svc('a', null, 1, 50), svc('b', null, 1, 0, { active: false })]).project.physical).toBe(50)
  })
  it('todos N/A: progresso indefinido (null, exibido "—"), sem erro', () => {
    const r = computeProgress([svc('a', null, 1, 0, { opStatus: 'not_applicable' })])
    expect(r.project.physical).toBeNull()
    expect(r.project.validated).toBeNull()
    expect(formatProgress(r.project.physical)).toBe('—')
  })
  it('grupo todo N/A sai do denominador do pai', () => {
    const r = computeProgress([
      grp('g1', null, 50), svc('s1', 'g1', 1, 0, { opStatus: 'not_applicable' }),
      grp('g2', null, 50), svc('s2', 'g2', 1, 80),
    ])
    expect(r.byNode.get('g1')?.physical).toBeNull()
    expect(r.project.physical).toBe(80)
  })
  it('obra sem nós: indefinido', () => {
    expect(computeProgress([]).project.physical).toBeNull()
  })
})

describe('pesos zero em todos os irmãos (decisão: média simples com aviso)', () => {
  it('usa média simples e marca weightsDefaulted', () => {
    const r = computeProgress([grp('g', null, 1), svc('a', 'g', 0, 100), svc('b', 'g', 0, 0)])
    expect(r.byNode.get('g')).toMatchObject({ physical: 50, weightsDefaulted: true })
    expect(r.project.physical).toBe(50)
    expect(r.project.weightsDefaulted).toBe(false)
  })
  it('peso zero com irmão de peso positivo: o de peso zero não influencia', () => {
    expect(computeProgress([svc('a', null, 0, 100), svc('b', null, 1, 0)]).project.physical).toBe(0)
  })
})

describe('3+ níveis: pai é média ponderada dos filhos, nunca pai + filhos', () => {
  const nodes: WbsNode[] = [
    grp('estrutura', null, 60),
    grp('fund', 'estrutura', 1), svc('sapatas', 'fund', 3, 100), svc('vigas-bald', 'fund', 1, 0),
    svc('pilares', 'estrutura', 1, 50),
    grp('acab', null, 40), svc('pintura', 'acab', 1, 25),
  ]
  const r = computeProgress(nodes)
  it('grupo de 3º nível', () => expect(r.byNode.get('fund')?.physical).toBe(75))
  it('grupo intermediário pondera os filhos diretos', () => expect(r.byNode.get('estrutura')?.physical).toBe(62.5))
  it('obra', () => expect(r.project.physical).toBe(0.6 * 62.5 + 0.4 * 25))
  it('peso do pai não se soma ao dos filhos', () => {
    const heavy = nodes.map((n) => (n.id === 'fund' ? { ...n, weight: 1000 } : n))
    expect(computeProgress(heavy).byNode.get('fund')?.physical).toBe(75)
  })
})

describe('método por quantidade', () => {
  it('executado/planejado', () => {
    expect(servicePercent(svc('q', null, 1, 0, { measurementMethod: 'quantity', plannedQty: 200, executedQty: 50 }))).toBe(25)
  })
  it('limitado a 100%', () => {
    expect(servicePercent(svc('q', null, 1, 0, { measurementMethod: 'quantity', plannedQty: 10, executedQty: 12 }))).toBe(100)
  })
  it('planejado zero ou ausente: erro de validação', () => {
    expect(() => servicePercent(svc('q', null, 1, 0, { measurementMethod: 'quantity', plannedQty: 0, executedQty: 1 }))).toThrow(ProgressError)
    expect(() => servicePercent(svc('q', null, 1, 0, { measurementMethod: 'quantity', plannedQty: null }))).toThrow(ProgressError)
  })
  it('executado ausente conta 0', () => {
    expect(servicePercent(svc('q', null, 1, 0, { measurementMethod: 'quantity', plannedQty: 10, executedQty: null }))).toBe(0)
  })
})

describe('percentual validado (decisão: tudo ou nada)', () => {
  it('conta 100 só quando concluído; senão 0', () => {
    const r = computeProgress([
      svc('a', null, 1, 100, { requiresInspection: true, qualityStatus: 'approved' }),
      svc('b', null, 1, 100, { requiresInspection: true, qualityStatus: 'awaiting_inspection' }),
      svc('c', null, 1, 90),
      svc('d', null, 1, 100),
    ])
    expect(r.project.physical).toBe(97.5)
    expect(r.project.validated).toBe(50)
  })
  it('concluído = finished e (sem inspeção ou aprovado)', () => {
    expect(isCompleted(svc('a', null, 1, 100))).toBe(true)
    expect(isCompleted(svc('a', null, 1, 100, { requiresInspection: true, qualityStatus: 'rejected' }))).toBe(false)
    expect(isCompleted(svc('a', null, 1, 100, { opStatus: 'in_progress' }))).toBe(false)
  })
  it('físico e validado são calculados separados por grupo', () => {
    const r = computeProgress([grp('g', null, 1), svc('a', 'g', 1, 60)])
    expect(r.byNode.get('g')).toMatchObject({ physical: 60, validated: 0 })
  })
})

describe('validação da árvore', () => {
  it('peso negativo', () => expect(() => computeProgress([svc('a', null, -1, 0)])).toThrow(ProgressError))
  it('percentual fora de 0–100', () => expect(() => computeProgress([svc('a', null, 1, 101)])).toThrow(ProgressError))
  it('pai inexistente', () => expect(() => computeProgress([svc('a', 'x', 1, 0)])).toThrow(ProgressError))
  it('serviço com filhos', () => expect(() => computeProgress([svc('a', null, 1, 0), svc('b', 'a', 1, 0)])).toThrow(ProgressError))
  it('ciclo', () => expect(() => computeProgress([grp('a', 'b', 1), grp('b', 'a', 1)])).toThrow(ProgressError))
  it('id repetido', () => expect(() => computeProgress([svc('a', null, 1, 0), svc('a', null, 1, 0)])).toThrow(ProgressError))
})

describe('redução de progresso (US-12)', () => {
  it('redução sem justificativa é bloqueada', () => {
    expect(validateProgressChange(60, 40, '')).toMatch(/justificativa/i)
    expect(validateProgressChange(60, 40, '   ')).toMatch(/justificativa/i)
  })
  it('redução com justificativa passa', () => expect(validateProgressChange(60, 40, 'Medição refeita no local')).toBeNull())
  it('aumento não exige justificativa', () => expect(validateProgressChange(40, 60, '')).toBeNull())
  it('fora de 0–100 é recusado', () => expect(validateProgressChange(40, 120, '')).not.toBeNull())
})

describe('exibição', () => {
  it('pt-BR com até 1 casa', () => {
    expect(formatProgress(44)).toBe('44%')
    expect(formatProgress(62.56)).toBe('62,6%')
    expect(formatProgress(0)).toBe('0%')
  })
})
