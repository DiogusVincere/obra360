// Telas com edição ainda não salva (RDO, FVS, avisos, cadastros). A atualização do app (pwa.ts) não recarrega uma aba com
// edição aberta, e sair da tela ou fechar a página pergunta antes (unsavedGuard.ts).
import { onScopeDispose } from 'vue'

const sources = new Set<() => boolean>()

/** Registra a tela enquanto ela existir (sai sozinha ao desmontar). */
export function trackUnsavedEdits(isDirty: () => boolean) {
  sources.add(isDirty)
  onScopeDispose(() => sources.delete(isDirty))
}

/** Formulário comparado com o último valor carregado ou salvo. A função devolvida marca o valor atual como salvo. */
export function trackUnsavedForm(read: () => unknown, isOpen: () => boolean = () => true) {
  let saved = JSON.stringify(read())
  trackUnsavedEdits(() => isOpen() && JSON.stringify(read()) !== saved)
  return () => { saved = JSON.stringify(read()) }
}

export function hasUnsavedEdits(): boolean {
  for (const isDirty of sources) {
    try { if (isDirty()) return true } catch { /* tela com erro: não conta */ }
  }
  return false
}

/** A pessoa já confirmou o descarte e a página vai recarregar: nada mais pergunta. */
export function discardUnsavedEdits() {
  sources.clear()
}
