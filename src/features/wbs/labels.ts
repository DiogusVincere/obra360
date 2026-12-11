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

export type ServerService = { op_status: OpStatus | null; quality_status: string | null; requires_inspection: boolean | null }

/**
 * Mensagem de confirmação a partir do estado devolvido pelo servidor após o envio (a exigência de inspeção
 * pode ter mudado entre a leitura da tela e o envio). Sem estado do servidor (fila offline), não afirma o destino.
 */
export function statusMessage(to: OpStatus, server: ServerService | null) {
  if (to !== 'finished') return `Status: ${opLabels[to]}.`
  if (!server) return 'Execução finalizada salva no aparelho. O estado final (inspeção) será confirmado ao sincronizar.'
  if (server.op_status !== 'finished') return `Status: ${server.op_status ? opLabels[server.op_status] : opLabels[to]}.`
  if (server.quality_status === 'awaiting_inspection') return 'Execução finalizada e enviada para inspeção.'
  return server.requires_inspection ? 'Execução finalizada.' : 'Status: Concluído.'
}

/** Rótulo da operação na fila: quando o envio ainda está pendente, o destino (inspeção ou concluído) não é certo. */
export const queueStatusLabel = (to: OpStatus) => (to === 'finished' ? 'Finalizar execução' : opLabels[to])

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
