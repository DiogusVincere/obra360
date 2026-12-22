import { nextTick } from 'vue'

/**
 * Enquanto um envio está em curso o formulário fica inerte (`:inert`), e o navegador tira o foco do que estava nele.
 * Chame antes de travar; no fim do envio, `await` o retorno para devolver o foco ao mesmo elemento ou, se ele saiu da
 * tela, ao alternativo (ex.: o aviso de resultado). Quem já levou o foco para outro lugar (o alerta de erro) não perde.
 */
export function rememberFocus(fallback?: () => HTMLElement | null | undefined): () => Promise<void> {
  const before = document.activeElement
  return async () => {
    await nextTick()
    const now = document.activeElement
    if (now && now !== document.body && now !== before) return
    const target = before instanceof HTMLElement && before !== document.body && before.isConnected ? before : fallback?.()
    target?.focus()
  }
}
