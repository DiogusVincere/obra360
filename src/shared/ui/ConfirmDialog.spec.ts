import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, expect, it } from 'vitest'
import ConfirmDialog from './ConfirmDialog.vue'
import { leaving, switching } from '@/features/auth/transition'

const wrappers: VueWrapper[] = []
const props = { open: true, title: 'Arquivar?', confirmLabel: 'Arquivar aviso', cancelLabel: 'Manter aviso' }
function mountDialog(extra: object = {}, text = 'Texto da confirmação.') {
  const w = mount(ConfirmDialog, { attachTo: document.body, props: { ...props, ...extra }, slots: { default: text ? `<p>${text}</p>` : '' } })
  wrappers.push(w)
  return w
}
const dialogs = () => [...document.body.querySelectorAll<HTMLElement>('[role="alertdialog"]')]
const key = (k: string, init: KeyboardEventInit = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }))
const buttons = () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]

beforeEach(() => {
  document.body.innerHTML = '<div id="app"><main><button id="opener">Abrir</button><h2 id="alvo" tabindex="-1">Alvo</h2></main></div>'
  document.body.style.overflow = ''
})
afterEach(() => { while (wrappers.length) wrappers.pop()!.unmount() })

it('abre já aberto: foco inicial em cancelar, rolagem travada e fundo inerte', async () => {
  const opener = document.getElementById('opener')!
  opener.focus()
  mountDialog()
  await nextTick(); await nextTick()
  expect(document.activeElement).toBe(buttons()[0])
  expect(document.body.style.overflow).toBe('hidden')
  expect(document.getElementById('app')!.hasAttribute('inert')).toBe(true)
  expect(dialogs()[0]!.getAttribute('aria-describedby')).toBeTruthy()
})

it('Esc cancela com o foco em qualquer lugar, inclusive fora do diálogo', async () => {
  const w = mountDialog()
  await nextTick(); await nextTick()
  ;(document.activeElement as HTMLElement).blur()
  key('Escape')
  expect(w.emitted('cancel')?.length).toBe(1)
})

it('clique no fundo não fecha e devolve o foco ao diálogo', async () => {
  const w = mountDialog()
  await nextTick(); await nextTick()
  ;(document.activeElement as HTMLElement).blur()
  document.body.querySelector<HTMLElement>('.dialog-backdrop')!.click()
  expect(w.emitted('cancel')).toBeUndefined()
  expect(document.activeElement).toBe(dialogs()[0])
})

it('Tab prende o foco dentro do diálogo', async () => {
  mountDialog()
  await nextTick(); await nextTick()
  const [cancel, confirm] = buttons()
  confirm!.focus()
  key('Tab')
  expect(document.activeElement).toBe(cancel)
  key('Tab', { shiftKey: true })
  expect(document.activeElement).toBe(confirm)
  ;(document.activeElement as HTMLElement).blur()
  key('Tab')
  expect(document.activeElement).toBe(cancel)
})

it('ao fechar devolve o foco a quem abriu; se ele sumiu, vai ao alvo estável', async () => {
  const opener = document.getElementById('opener')!
  opener.focus()
  const w = mountDialog({ open: false, returnFocus: '#alvo' })
  await w.setProps({ open: true })
  await nextTick(); await nextTick()
  await w.setProps({ open: false })
  expect(document.activeElement).toBe(opener)
  opener.focus()
  await w.setProps({ open: true })
  await nextTick(); await nextTick()
  opener.remove()
  await w.setProps({ open: false })
  expect(document.activeElement?.id).toBe('alvo')
})

it('sem alvo, o foco vai para o main', async () => {
  const opener = document.getElementById('opener')!
  opener.focus()
  const w = mountDialog()
  await nextTick(); await nextTick()
  opener.remove()
  await w.setProps({ open: false })
  expect(document.activeElement?.tagName).toBe('MAIN')
})

it('desmontar aberto devolve o foco e libera rolagem e fundo', async () => {
  const opener = document.getElementById('opener')!
  opener.focus()
  const w = mountDialog()
  await nextTick(); await nextTick()
  w.unmount()
  wrappers.pop()
  expect(document.activeElement).toBe(opener)
  expect(document.body.style.overflow).toBe('')
  expect(document.getElementById('app')!.hasAttribute('inert')).toBe(false)
})

it('sem texto no corpo, não usa aria-describedby', async () => {
  mountDialog({}, '')
  await nextTick(); await nextTick()
  expect(dialogs()[0]!.hasAttribute('aria-describedby')).toBe(false)
})

it('com dois diálogos, só o do topo responde ao Esc e a rolagem só solta ao fechar o último', async () => {
  const a = mountDialog({ title: 'A' })
  await nextTick(); await nextTick()
  const b = mountDialog({ title: 'B' })
  await nextTick(); await nextTick()
  key('Escape')
  expect(b.emitted('cancel')?.length).toBe(1)
  expect(a.emitted('cancel')).toBeUndefined()
  await b.setProps({ open: false })
  expect(document.body.style.overflow).toBe('hidden')
  key('Escape')
  expect(a.emitted('cancel')?.length).toBe(1)
  await a.setProps({ open: false })
  expect(document.body.style.overflow).toBe('')
})

it('confirmar pode ficar bloqueado, com o motivo ligado ao botão', async () => {
  const view = mount(ConfirmDialog, { props: { ...props, confirmDisabled: true, confirmDescribedby: 'motivo' }, attachTo: document.body })
  await flushPromises()
  const confirm = document.body.querySelectorAll<HTMLButtonElement>('.dialog-actions button')[1]!
  expect(confirm.disabled).toBe(true)
  expect(confirm.getAttribute('aria-describedby')).toBe('motivo')
  view.unmount()
})

it('troca de conta ou saída da página com o diálogo aberto: cancela, sem confirmar', async () => {
  const w = mountDialog()
  await flushPromises()
  switching.value = true
  await nextTick()
  expect(w.emitted('cancel')).toHaveLength(1)
  expect(w.emitted('confirm')).toBeUndefined()
  switching.value = false
  await nextTick()
  leaving.value = true
  await nextTick()
  expect(w.emitted('cancel')).toHaveLength(2)
  leaving.value = false
})

it('aberto com o foco no body (Safari): ao fechar, o foco vai ao alvo de returnFocus, não ao body', async () => {
  ;(document.activeElement as HTMLElement | null)?.blur()
  expect(document.activeElement).toBe(document.body)
  const w = mountDialog({ open: false, returnFocus: '#alvo' })
  await w.setProps({ open: true })
  await nextTick(); await nextTick()
  await w.setProps({ open: false })
  expect(document.activeElement?.id).toBe('alvo')
})

it('confirmar bloqueado: o motivo, que mora fora do diálogo, aparece dentro dele e é o que o botão descreve', async () => {
  document.body.insertAdjacentHTML('beforeend', '<p id="faixa">Somente leitura: sem conexão e com o login vencido.</p>')
  mountDialog({ confirmDisabled: true, confirmDescribedby: 'faixa' })
  await flushPromises()
  const caixa = dialogs()[0]!
  expect(caixa.textContent).toContain('Somente leitura: sem conexão e com o login vencido.')
  const confirmar = buttons()[1]!
  expect(confirmar.disabled).toBe(true)
  expect(caixa.contains(document.getElementById(confirmar.getAttribute('aria-describedby')!))).toBe(true)
})

it('confirmar bloqueado: o texto copiado acompanha a faixa quando ela muda com o diálogo aberto', async () => {
  document.body.insertAdjacentHTML('beforeend', '<p id="faixa">Verificando conexão…</p>')
  mountDialog({ confirmDisabled: true, confirmDescribedby: 'faixa' })
  await flushPromises()
  expect(dialogs()[0]!.textContent).toContain('Verificando conexão…')
  document.getElementById('faixa')!.textContent = 'Sem conexão e com o login vencido.'
  await flushPromises()
  await nextTick()
  expect(dialogs()[0]!.textContent).toContain('Sem conexão e com o login vencido.')
  expect(dialogs()[0]!.textContent).not.toContain('Verificando conexão…')
})
