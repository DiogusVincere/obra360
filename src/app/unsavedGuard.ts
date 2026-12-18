import type { RouteLocationNormalized } from 'vue-router'
import { switching } from '@/features/auth/transition'
import { hasOpenEdits, hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import { reloading } from './pwa'

export const LEAVE_MESSAGE = 'Sair desta tela e descartar o que não foi salvo?'

/**
 * Pergunta antes de trocar de tela com edição não salva. Mudança só de query ou hash não troca de tela (o RDO já pergunta
 * ao trocar de dia). Na troca de identidade (Sair, outra conta, sessão vencida) não pergunta: a tela guarda o rascunho.
 */
export function confirmLeave(to: Pick<RouteLocationNormalized, 'path'>, from: Pick<RouteLocationNormalized, 'path'>) {
  return to.path === from.path || switching.value || !hasOpenEdits() || window.confirm(LEAVE_MESSAGE)
}

/** Recarregar, fechar a aba ou ir a outro site: quem pergunta é o navegador. Um só para todas as telas (main.ts). */
export function warnBeforeUnload(event: BeforeUnloadEvent) {
  // Atualização do app já confirmada: não pergunta de novo.
  if (switching.value || reloading.value || !hasUnsavedEdits()) return
  event.preventDefault()
  event.returnValue = ''
}
