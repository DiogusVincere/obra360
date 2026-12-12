import { ref } from 'vue'

/** A aba está trocando de identidade (sessão perdida ou outra pessoa assumiu): a tela fica oculta e inerte até recarregar. */
export const switching = ref(false)

/** Recebe o id de quem era o dono da aba (imutável durante a transição). */
type Hook = (previousUserId: string | null) => unknown
const hooks = new Set<Hook>()

/** Telas com trabalho ainda fora da fila registram aqui como guardá-lo, sob o dono original, antes do reload obrigatório. */
export function onIdentityTransition(fn: Hook): () => void {
  hooks.add(fn)
  return () => { hooks.delete(fn) }
}

export async function runTransitionHooks(previousUserId: string | null = null): Promise<void> {
  await Promise.allSettled([...hooks].map((h) => Promise.resolve().then(() => h(previousUserId))))
}

export function resetTransitionForTests() {
  switching.value = false
  hooks.clear()
}
