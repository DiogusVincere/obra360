// Trava a rolagem da página de fundo enquanto um diálogo (foto aberta, ajuda de serviço oculto) está aberto.
// Conta quem travou: dois diálogos abertos juntos só soltam a página quando o último fechar.
let locks = 0
let saved = ''

/** Trava a rolagem do fundo; devolve a função que solta (chamar mais de uma vez não solta a de outro). */
export function lockScroll(): () => void {
  if (typeof document === 'undefined') return () => undefined
  if (locks === 0) {
    saved = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
  locks++
  let released = false
  return () => {
    if (released) return
    released = true
    locks--
    if (locks === 0) document.body.style.overflow = saved
  }
}
