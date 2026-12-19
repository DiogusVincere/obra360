import { ref } from 'vue'
import { goTo } from './navigation'

/** A aba está trocando de identidade (sessão perdida ou outra pessoa assumiu): a tela fica oculta e inerte até recarregar. */
export const switching = ref(false)

/** Destino que não abriu. Sem rede, o Safari (WebKit) mantém a página antiga em vez de mostrar a página de erro dele. */
export const stuckUrl = ref('')
/** Saída em andamento: a página ainda pode ser trocada. */
export const leaving = ref(false)
export const STUCK_MS = 5000
let stuckTimer: ReturnType<typeof setTimeout> | undefined

/** Troca a página inteira. Se ela continuar aqui depois do prazo, o App tira a tela antiga e oferece tentar de novo. */
export function leavePage(url: string) {
  leaving.value = true
  goTo(url)
  clearTimeout(stuckTimer)
  stuckTimer = setTimeout(() => { leaving.value = false; stuckUrl.value = url }, STUCK_MS)
}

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
  clearTimeout(stuckTimer)
  switching.value = false
  leaving.value = false
  stuckUrl.value = ''
  hooks.clear()
}
