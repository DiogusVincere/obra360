import type { OpStatus } from './api'

const opLabels: Record<OpStatus, string> = {
  not_started: 'Não iniciado', in_progress: 'Em andamento', finished: 'Concluído', suspended: 'Suspenso',
  cancelled: 'Cancelado', not_applicable: 'Não se aplica',
}

export const transitionLabel = (to: OpStatus) => opLabels[to]

/**
 * US-27: finalizar a execução de um serviço que exige inspeção já o envia para inspeção (banco:
 * `change_service_status` passa a qualidade para "aguardando inspeção"). "Concluído" só vale com inspeção
 * aprovada (ADR-0002), por isso o botão fala em finalizar a execução, não em concluir.
 */
export const finishLabel = (requiresInspection: boolean | null) =>
  requiresInspection ? 'Finalizar execução e enviar para inspeção' : 'Concluir'

/** Pergunta antes de finalizar quando quem toca não pode reabrir (só o engenheiro reabre). */
export const finishConfirmation = (name: string, requiresInspection: boolean | null) => ({
  question: requiresInspection
    ? `Finalizar a execução de ${name} e enviar para inspeção? Depois disso, só o engenheiro pode reabrir.`
    : `Concluir ${name}? Depois disso, só o engenheiro pode reabrir.`,
  confirm: requiresInspection ? 'Finalizar e enviar' : 'Concluir',
  cancel: 'Cancelar',
})

export type ServerService = { op_status: OpStatus | null; quality_status: string | null; requires_inspection: boolean | null }

/** Aviso de qualquer ação guardada no aparelho sem rede. */
export const QUEUED_MESSAGE =
  'Ficou guardado neste aparelho e será enviado quando a internet voltar, com o app aberto. Se der erro no envio, avisaremos aqui.'

/**
 * Mensagem após a mudança de status, a partir do estado devolvido pelo servidor (a exigência de inspeção
 * pode ter mudado entre a leitura da tela e o envio). Sem estado do servidor (fila offline), não afirma o destino.
 */
export function statusMessage(to: OpStatus, server: ServerService | null, requiresInspection: boolean | null = null) {
  if (!server) {
    if (to !== 'finished') return QUEUED_MESSAGE
    return requiresInspection
      ? 'A finalização ficou guardada neste aparelho. O envio para inspeção acontece quando a internet voltar, com o app aberto.'
      : 'A conclusão ficou guardada neste aparelho e será enviada quando a internet voltar, com o app aberto.'
  }
  if (!server.op_status) return 'Não foi possível confirmar o novo status. Atualize a tela para conferir.'
  if (server.op_status !== to) {
    return `O status não mudou para "${opLabels[to]}": o serviço continua "${opLabels[server.op_status]}". Atualize a tela para conferir.`
  }
  if (to !== 'finished') return `Status: ${opLabels[to]}.`
  if (server.quality_status === 'awaiting_inspection') return 'Execução finalizada e enviada para inspeção.'
  return server.requires_inspection ? 'Execução finalizada.' : 'Status: Concluído.'
}

/** Rótulo curto do destino na fila (sem nome do serviço). */
export const queueStatusLabel = (to: OpStatus) => (to === 'finished' ? 'Finalizar execução' : opLabels[to])

/** Rótulo da operação na fila: o destino (inspeção ou concluído) só se confirma no servidor. */
export function queueLabel(name: string, to: OpStatus, requiresInspection: boolean | null) {
  if (to !== 'finished') return `${name}: ${opLabels[to].toLowerCase()}`
  return requiresInspection ? `${name}: finalizar execução e enviar para inspeção` : `${name}: concluir`
}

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
