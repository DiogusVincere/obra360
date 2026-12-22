import { afterEach, expect, it } from 'vitest'
import { rememberFocus } from './focus'

afterEach(() => { document.body.innerHTML = '' })

function field(id: string) {
  const input = document.createElement('input')
  input.id = id
  document.body.append(input)
  return input
}

it('devolve o foco ao campo que o perdeu durante o envio', async () => {
  const input = field('a')
  input.focus()
  const back = rememberFocus()
  input.blur()
  await back()
  expect(document.activeElement).toBe(input)
})

it('usa o alternativo quando o campo saiu da tela, e não tira o foco de quem já o recebeu', async () => {
  const gone = field('a')
  const notice = field('b')
  gone.focus()
  const back = rememberFocus(() => notice)
  gone.remove()
  await back()
  expect(document.activeElement).toBe(notice)

  const other = field('c')
  const input = field('d')
  input.focus()
  const again = rememberFocus()
  other.focus()
  await again()
  expect(document.activeElement).toBe(other)
})
