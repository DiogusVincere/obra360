import { expect, it } from 'vitest'
import { lockScroll } from './scrollLock'

it('trava a rolagem do fundo e só solta quando o último diálogo fecha; soltar duas vezes não solta o de outro', () => {
  document.body.style.overflow = 'auto'
  const first = lockScroll()
  expect(document.body.style.overflow).toBe('hidden')
  const second = lockScroll()
  first()
  first()
  expect(document.body.style.overflow).toBe('hidden')
  second()
  expect(document.body.style.overflow).toBe('auto')
})
