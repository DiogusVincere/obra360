import type { OpStatus } from './api'

const opLabels: Record<OpStatus, string> = {
  not_started: 'Não iniciado', in_progress: 'Em andamento', finished: 'Concluído', suspended: 'Suspenso',
  cancelled: 'Cancelado', not_applicable: 'Não se aplica',
}

export const transitionLabel = (to: OpStatus) => opLabels[to]

/**
 * US-27: concluir um serviço que exige inspeção já o envia para inspeção (banco: `change_service_status`
 * passa a qualidade para "aguardando inspeção"). O botão e a mensagem dizem isso a quem está em campo.
 */
export const finishLabel = (requiresInspection: boolean | null) =>
  requiresInspection ? 'Concluir e enviar para inspeção' : 'Concluir'

export const statusMessage = (to: OpStatus, requiresInspection: boolean | null) =>
  to === 'finished' && requiresInspection ? 'Execução finalizada e enviada para inspeção.' : `Status: ${opLabels[to]}.`

/**
 * Rótulo do status operacional. "Concluído" é estado derivado (ADR-0002, modelo de domínio §3 item 4):
 * execução finalizada e, quando a inspeção é exigida, inspeção aprovada. Sem isso, "Execução finalizada".
 */
export function serviceStatus(s: { op_status: OpStatus | null; requires_inspection: boolean | null; quality_status: string | null }) {
  if (!s.op_status) return null
  if (s.op_status === 'finished') {
    const done = !s.requires_inspection || s.quality_status === 'approved'
    return { label: done ? 'Concluído' : 'Execução finalizada', ok: done }
  }
  return { label: opLabels[s.op_status], ok: false }
}

/** Número digitado em pt-BR ("40,5") ou com ponto; vazio ou inválido → null. */
export function parseDecimal(raw: string): number | null {
  const text = raw.trim()
  if (!text) return null
  const value = Number(text.replace(',', '.'))
  return Number.isFinite(value) ? value : null
}

/**
 * Lembrete da equipe: serviço com inspeção aprovada que ainda não tem foto publicada ao cliente.
 * `clientPhotoNodes` null = não foi possível consultar (sem rede): não avisa.
 */
export function validatedWithoutClientPhoto(
  node: { kind: string; quality_status: string | null; id: string },
  clientPhotoNodes: ReadonlySet<string> | null,
): boolean {
  return node.kind === 'service' && node.quality_status === 'approved' && clientPhotoNodes !== null
    && !clientPhotoNodes.has(node.id)
}
