// Telas com edição ainda não salva (RDO, FVS, avisos, cadastros). A atualização do app (pwa.ts) não recarrega uma aba com
// edição aberta, nem a recarga automática de chunk velho.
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

/** Somente para testes. */
export function resetUnsavedEditsForTests() {
  sources.clear()
}
