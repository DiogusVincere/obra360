import type { RouteLocationNormalized } from 'vue-router'
import { switching } from '@/features/auth/transition'
import { hasOpenEdits, hasUnsavedEdits, LEAVE_MESSAGE } from '@/shared/lib/unsavedEdits'
import { reloading } from './pwa'

// O texto mora com o registro das edições: importá-lo daqui levaria este arquivo para o pacote de cada tela.
export { LEAVE_MESSAGE }

/**
 * Pergunta antes de trocar de tela com edição não salva. Mudança só de query ou hash não troca de tela (o RDO já pergunta
 * ao trocar de dia). Na troca de identidade (Sair, outra conta, sessão vencida) não pergunta
 * aqui: "Sair" já perguntou (App.vue), e só o RDO e o adendo guardam o rascunho; o resto do que está digitado se perde.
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
