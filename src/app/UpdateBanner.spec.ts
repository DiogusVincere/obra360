import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const pendingPrompt = vi.hoisted(() => vi.fn())
const performUpdate = vi.hoisted(() => vi.fn())
const reloadBlocked = vi.hoisted(() => ({ value: false }))
vi.mock('./pwa', async () => {
  const { ref } = await import('vue')
  const blocked = ref(false)
  Object.defineProperty(reloadBlocked, 'value', { get: () => blocked.value, set: (v: boolean) => { blocked.value = v } })
  return { pendingPrompt, performUpdate, reloadBlocked: blocked }
})

import UpdateBanner from './UpdateBanner.vue'

const mountIt = () => mount(UpdateBanner, { attachTo: document.body })
const buttonByText = (w: ReturnType<typeof mountIt>, t: string) => w.findAll('button').find((b) => b.text() === t)!

describe('UpdateBanner', () => {
  beforeEach(() => { vi.clearAllMocks(); reloadBlocked.value = false; document.body.innerHTML = '' })

  it('versão nova ativada em outra aba com edição aberta aqui: pede para salvar e recarregar, sem atualizar', async () => {
    reloadBlocked.value = true
    const w = mountIt()
    expect(w.text()).toContain('Salve o que está editando')
    expect(buttonByText(w, 'Recarregar')).toBeTruthy()
    expect(w.findAll('button').some((b) => b.text() === 'Atualizar')).toBe(false)
  })

  it('sem pendências atualiza direto', async () => {
    pendingPrompt.mockResolvedValue(null)
    const w = mountIt()
    expect(w.attributes('role')).toBe('status')
    expect(w.text()).toContain('Nova versão disponível')
    await buttonByText(w, 'Atualizar').trigger('click')
    await flushPromises()
    expect(performUpdate).toHaveBeenCalledTimes(1)
  })

  it('com pendências pergunta no banner, com foco no botão de confirmar', async () => {
    pendingPrompt.mockResolvedValue('Há 2 itens ainda não enviados. Eles continuam guardados neste aparelho. Atualizar agora?')
    const w = mountIt()
    await buttonByText(w, 'Atualizar').trigger('click')
    await flushPromises()
    expect(w.attributes('role')).toBe('alertdialog')
    expect(w.text()).toContain('Há 2 itens')
    expect(performUpdate).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(buttonByText(w, 'Atualizar agora').element)
    await buttonByText(w, 'Atualizar agora').trigger('click')
    expect(performUpdate).toHaveBeenCalledTimes(1)
  })

  it('Cancelar e Esc voltam ao aviso sem atualizar e devolvem o foco', async () => {
    pendingPrompt.mockResolvedValue('Há 2 itens ...')
    const w = mountIt()
    await buttonByText(w, 'Atualizar').trigger('click')
    await flushPromises()
    await buttonByText(w, 'Cancelar').trigger('click')
    expect(w.attributes('role')).toBe('status')
    expect(performUpdate).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(buttonByText(w, 'Atualizar').element)

    await buttonByText(w, 'Atualizar').trigger('click')
    await flushPromises()
    await buttonByText(w, 'Atualizar agora').trigger('keydown', { key: 'Escape' })
    expect(w.attributes('role')).toBe('status')
    expect(performUpdate).not.toHaveBeenCalled()
  })

  it('trava o duplo clique: botão desabilitado, aria-busy e uma só atualização', async () => {
    let release: () => void = () => undefined
    pendingPrompt.mockReturnValue(new Promise((r) => { release = () => r(null) }))
    performUpdate.mockReturnValue(new Promise(() => undefined))
    const w = mountIt()
    const btn = buttonByText(w, 'Atualizar')
    await btn.trigger('click')
    await btn.trigger('click')
    expect(btn.attributes('disabled')).toBeDefined()
    expect(btn.attributes('aria-busy')).toBe('true')
    release()
    await flushPromises()
    await btn.trigger('click')
    expect(pendingPrompt).toHaveBeenCalledTimes(1)
    expect(performUpdate).toHaveBeenCalledTimes(1)
  })
})
