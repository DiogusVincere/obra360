// Telas com edição ainda não salva (RDO, FVS, avisos, cadastros). A atualização do app (pwa.ts) não recarrega uma aba com
// edição aberta, e sair da tela ou fechar a página pergunta antes (unsavedGuard.ts).
import { onScopeDispose } from 'vue'

const sources = new Set<() => boolean>()

export const LEAVE_MESSAGE = 'Sair desta tela e descartar o que não foi salvo?'

/** Registra a tela enquanto ela existir (sai sozinha ao desmontar). */
export function trackUnsavedEdits(isDirty: () => boolean) {
  sources.add(isDirty)
  onScopeDispose(() => sources.delete(isDirty))
}

/** Formulário comparado com o último valor carregado ou salvo. A função devolvida marca o valor atual como salvo; `dirty()` diz
 * se há algo digitado desde então, para perguntar antes de trocar de registro. */
export function trackUnsavedForm(read: () => unknown, isOpen: () => boolean = () => true) {
  let saved = JSON.stringify(read())
  const dirty = () => isOpen() && JSON.stringify(read()) !== saved
  trackUnsavedEdits(dirty)
  return Object.assign(() => { saved = JSON.stringify(read()) }, { dirty })
}

const links = new Set<() => string | false>()

/**
 * Link que só existe na memória da aba (relatório recebido, convite ou link recém-gerado): a atualização do app não recarrega a
 * tela sozinha e mostra o texto devolvido, que diz o que fazer para não perder o link.
 */
export function trackOpenLink(hint: () => string | false) {
  links.add(hint)
  onScopeDispose(() => links.delete(hint))
}
export const openLinkHint = () => [...links].map((hint) => hint()).find(Boolean) || ''
export const NEW_LINK_HINT = 'Copie antes o link gerado nesta tela: ele não será mostrado de novo.'

let saving = 0

/** Trabalho ainda fora do aparelho e da tela (foto em preparo). Chamar a função devolvida assim que estiver gravado. */
export function trackSaving() {
  let open = true
  saving++
  return () => { if (open) { open = false; saving-- } }
}

/** Recarregar perderia algo: edição na tela ou gravação em curso. */
export const hasUnsavedEdits = () => saving > 0 || hasOpenEdits()

/** Só o que está digitado na tela: trocar de tela dentro do app não interrompe a gravação em curso. */
export function hasOpenEdits(): boolean {
  for (const isDirty of sources) {
    try { if (isDirty()) return true } catch { /* tela com erro: não conta */ }
  }
  return false
}
