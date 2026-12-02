// Cálculo de progresso da EAP (módulo 3). Funções puras: usadas pelo modo campo (offline) e pela tela do engenheiro.
// Fonte de verdade no servidor será a função SQL única (plano de testes §3); os casos de progress.spec.ts são o
// contrato que a versão SQL precisa reproduzir.
//
// Regras (modelo de domínio §3, prompt mestre §16.4, ADR-0002):
// - Só serviços (folhas) têm execução; grupo = Σ(peso × progresso) / Σ(peso) dos filhos que contam.
// - Pesos são relativos entre irmãos: o peso do pai nunca se soma ao dos filhos.
// - Não contam: serviço "não aplicável" ou "cancelado", nó inativo e grupo sem nenhum filho que conte.
// - Nada conta → progresso indefinido (null, exibido "—"), nunca 0% nem erro.
// - Todos os irmãos que contam com peso 0 → média simples, sinalizada (decisão de 02/12/2026).
// - Percentual validado → serviço vale 100 se concluído, senão 0 (tudo ou nada; decisão de 02/12/2026).
// - Concluído = op_status "finished" e (sem inspeção obrigatória ou qualidade "approved").

export type OpStatus = 'not_started' | 'in_progress' | 'finished' | 'suspended' | 'cancelled' | 'not_applicable'
export type QualityStatus =
  | 'not_applicable' | 'awaiting_inspection' | 'approved' | 'rejected' | 'in_correction' | 'awaiting_reinspection'
export type MeasurementMethod = 'percent' | 'quantity' | 'milestones'

type NodeBase = { id: string; parentId: string | null; weight: number; active: boolean }
export type WbsGroup = NodeBase & { kind: 'group' }
export type WbsService = NodeBase & {
  kind: 'service'
  measurementMethod: MeasurementMethod
  /** Percentual informado (métodos "percent" e "milestones"). */
  percent: number | null
  plannedQty?: number | null
  executedQty?: number | null
  opStatus: OpStatus
  qualityStatus: QualityStatus
  requiresInspection: boolean
}
export type WbsNode = WbsGroup | WbsService

export type NodeProgress = {
  /** Progresso físico 0–100, ou null quando nada conta. */
  physical: number | null
  /** Percentual validado tecnicamente 0–100, ou null quando nada conta. */
  validated: number | null
  /** true quando os filhos que contam tinham todos peso 0 e foi usada média simples. */
  weightsDefaulted: boolean
}

export type ProgressResult = { project: NodeProgress; byNode: Map<string, NodeProgress> }

export class ProgressError extends Error {
  constructor(message: string, readonly nodeId?: string) {
    super(message)
    this.name = 'ProgressError'
  }
}

const UNDEFINED: NodeProgress = { physical: null, validated: null, weightsDefaulted: false }

export function isCompleted(s: WbsService): boolean {
  return s.opStatus === 'finished' && (!s.requiresInspection || s.qualityStatus === 'approved')
}

function isExcludedService(s: WbsService): boolean {
  return s.opStatus === 'cancelled' || s.opStatus === 'not_applicable'
}

function checkPercent(value: number, nodeId: string): number {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new ProgressError('Percentual precisa estar entre 0 e 100', nodeId)
  }
  return value
}

/** Progresso físico de um serviço, 0–100. */
export function servicePercent(s: WbsService): number {
  if (s.measurementMethod === 'quantity') {
    const planned = s.plannedQty ?? 0
    if (!(planned > 0)) throw new ProgressError('Quantidade planejada precisa ser maior que zero', s.id)
    const executed = s.executedQty ?? 0
    if (executed < 0) throw new ProgressError('Quantidade executada não pode ser negativa', s.id)
    return Math.min((executed / planned) * 100, 100)
  }
  return checkPercent(s.percent ?? 0, s.id)
}

function aggregate(items: Array<{ weight: number; value: number }>): { value: number | null; defaulted: boolean } {
  if (items.length === 0) return { value: null, defaulted: false }
  const totalWeight = items.reduce((acc, i) => acc + i.weight, 0)
  if (totalWeight === 0) return { value: items.reduce((acc, i) => acc + i.value, 0) / items.length, defaulted: true }
  return { value: items.reduce((acc, i) => acc + i.weight * i.value, 0) / totalWeight, defaulted: false }
}

function validateTree(nodes: WbsNode[]): Map<string | null, WbsNode[]> {
  const byId = new Map<string, WbsNode>()
  for (const n of nodes) {
    if (byId.has(n.id)) throw new ProgressError('Nó repetido na EAP', n.id)
    if (!Number.isFinite(n.weight) || n.weight < 0) throw new ProgressError('Peso não pode ser negativo', n.id)
    byId.set(n.id, n)
  }
  const children = new Map<string | null, WbsNode[]>()
  for (const n of nodes) {
    if (n.parentId !== null) {
      const parent = byId.get(n.parentId)
      if (!parent) throw new ProgressError('Nó pai não encontrado', n.id)
      if (parent.kind === 'service') throw new ProgressError('Serviço não pode ter subitens', parent.id)
    }
    const list = children.get(n.parentId) ?? []
    list.push(n)
    children.set(n.parentId, list)
  }
  // ciclo: todo nó precisa alcançar a raiz em no máximo nodes.length passos
  for (const n of nodes) {
    let cur: WbsNode | undefined = n
    for (let steps = 0; cur && cur.parentId !== null; steps++) {
      if (steps > nodes.length) throw new ProgressError('A EAP tem um ciclo entre nós', n.id)
      cur = byId.get(cur.parentId)
    }
  }
  return children
}

/** Calcula físico e validado de cada nó e da obra (raízes como filhas da obra, com peso relativo). */
export function computeProgress(nodes: WbsNode[]): ProgressResult {
  const children = validateTree(nodes)
  const byNode = new Map<string, NodeProgress>()

  function visit(n: WbsNode): NodeProgress {
    let result: NodeProgress
    if (n.kind === 'service') {
      result = isExcludedService(n)
        ? UNDEFINED
        : { physical: servicePercent(n), validated: isCompleted(n) ? 100 : 0, weightsDefaulted: false }
    } else {
      result = combine(children.get(n.id) ?? [])
    }
    byNode.set(n.id, result)
    return result
  }

  function combine(list: WbsNode[]): NodeProgress {
    const counted = list
      .map((c) => ({ node: c, p: visit(c) }))
      .filter(({ node, p }) => node.active && p.physical !== null)
    const physical = aggregate(counted.map(({ node, p }) => ({ weight: node.weight, value: p.physical as number })))
    const validated = aggregate(counted.map(({ node, p }) => ({ weight: node.weight, value: p.validated as number })))
    return { physical: physical.value, validated: validated.value, weightsDefaulted: physical.defaulted }
  }

  return { project: combine(children.get(null) ?? []), byNode }
}

/** Regra de atualização no campo (US-12). Retorna a mensagem de erro, ou null se a mudança é válida. */
export function validateProgressChange(before: number, after: number, justification: string | null | undefined): string | null {
  if (!Number.isFinite(after) || after < 0 || after > 100) return 'O percentual precisa estar entre 0 e 100.'
  if (after < before && !justification?.trim()) return 'Para reduzir o progresso, escreva a justificativa.'
  return null
}

const percentFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

/** Exibição: "44%", "62,6%"; indefinido vira "—". */
export function formatProgress(value: number | null): string {
  return value === null ? '—' : `${percentFormat.format(value)}%`
}
