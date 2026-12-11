// Telas com edição ainda não salva (ex.: rascunho do RDO). A atualização do app (pwa.ts) não recarrega uma aba com
// edição aberta, nem a recarga automática de chunk velho.
import { onScopeDispose } from 'vue'

const sources = new Set<() => boolean>()

/** Registra a tela enquanto ela existir (sai sozinha ao desmontar). */
export function trackUnsavedEdits(isDirty: () => boolean) {
  sources.add(isDirty)
  onScopeDispose(() => sources.delete(isDirty))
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
