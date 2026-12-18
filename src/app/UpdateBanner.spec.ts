import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { trackOpenLink, trackUnsavedEdits } from '@/shared/lib/unsavedEdits'

const pendingPrompt = vi.hoisted(() => vi.fn())
const performUpdate = vi.hoisted(() => vi.fn())
const reloadBlocked = vi.hoisted(() => ({ value: false }))
const reloading = vi.hoisted(() => ({ value: false }))
vi.mock('./pwa', async () => {
  const { ref } = await import('vue')
  const share = (outer: { value: boolean }) => {
    const inner = ref(false)
    Object.defineProperty(outer, 'value', { get: () => inner.value, set: (v: boolean) => { inner.value = v } })
    return inner
  }
  return { performUpdate, reloadBlocked: share(reloadBlocked), reloading: share(reloading), reloadPage: vi.fn() }
})
const route = vi.hoisted(() => ({ meta: {} as { portal?: boolean } }))
const isPortal = vi.hoisted(() => ({ read: (): boolean => false }))
vi.mock('vue-router', () => ({ useRoute: () => route }))
vi.mock('./updatePrompt', () => ({ pendingPrompt, UNSAVED_EDITS_MESSAGE: 'Há alterações não salvas. Atualizar agora?',
  OPEN_LINK_MESSAGE: 'Abra de novo o link. Atualizar agora?', countPendingOps: vi.fn(),
  realCountDeps: (read: () => boolean) => { isPortal.read = read } }))

import UpdateBanner from './UpdateBanner.vue'

const mountIt = () => mount(UpdateBanner, { attachTo: document.body })
const buttonByText = (w: ReturnType<typeof mountIt>, t: string) => w.findAll('button').find((b) => b.text() === t)!

describe('UpdateBanner', () => {
  beforeEach(() => { vi.clearAllMocks(); reloadBlocked.value = false; reloading.value = false; document.body.innerHTML = '' })

  it('versão nova ativada em outra aba com edição aberta aqui: pede para salvar e recarregar, sem atualizar', async () => {
    reloadBlocked.value = true
    const w = mountIt()
    expect(w.text()).toContain('Salve o que está editando')
    expect(buttonByText(w, 'Recarregar')).toBeTruthy()
    expect(w.findAll('button').some((b) => b.text() === 'Atualizar')).toBe(false)
  })

  it('relatório aberto por link: avisa que será preciso abrir o link de novo, e a confirmação vale para recarregar', async () => {
    const scope = effectScope()
    scope.run(() => trackOpenLink(() => true))
    pendingPrompt.mockResolvedValue('Abra de novo o link. Atualizar agora?')
    const w = mountIt()
    await buttonByText(w, 'Atualizar').trigger('click')
    await flushPromises()
    await buttonByText(w, 'Atualizar agora').trigger('click')
    expect(performUpdate).toHaveBeenCalledWith(true)
    w.unmount()
    reloadBlocked.value = true
    expect(mountIt().text()).toContain('abra de novo o link do relatório')
    scope.stop()
  })

  it('portal decidido pela rota (o endereço pode vir como /Portal/obras)', async () => {
    pendingPrompt.mockImplementation(async (deps: { countPending: () => unknown }) => { deps.countPending(); return null })
    route.meta = { portal: true }
    await buttonByText(mountIt(), 'Atualizar').trigger('click')
    expect(isPortal.read()).toBe(true)
    route.meta = {}
    expect(isPortal.read()).toBe(false)
  })

  it('outra aba atualiza com a pergunta aberta aqui: a pergunta fecha e o foco vai para Recarregar', async () => {
    pendingPrompt.mockResolvedValue('Há alterações não salvas. Atualizar agora?')
    const w = mountIt()
    await buttonByText(w, 'Atualizar').trigger('click')
    await flushPromises()
    expect(w.attributes('role')).toBe('alertdialog')
    reloadBlocked.value = true
    await flushPromises()
    expect(w.attributes('role')).toBe('status')
    expect(buttonByText(w, 'Atualizar agora')).toBeUndefined()
    expect(document.activeElement).toBe(buttonByText(w, 'Recarregar').element)
  })

  it('outra aba atualiza durante a contagem: não pergunta nem pede a atualização', async () => {
    pendingPrompt.mockImplementation(async () => { reloadBlocked.value = true; return null })
    const w = mountIt()
    await buttonByText(w, 'Atualizar').trigger('click')
    await flushPromises()
    expect(performUpdate).not.toHaveBeenCalled()
    expect(buttonByText(w, 'Recarregar')).toBeTruthy()
  })

  it('recarga que não acontece no prazo: o botão volta a funcionar', async () => {
    pendingPrompt.mockResolvedValue(null)
    performUpdate.mockImplementation(async () => { reloading.value = true })
    const w = mountIt()
    await buttonByText(w, 'Atualizar').trigger('click')
    await flushPromises()
    expect(buttonByText(w, 'Atualizar').attributes('disabled')).toBeDefined()
    reloading.value = false
    await flushPromises()
    expect(buttonByText(w, 'Atualizar').attributes('disabled')).toBeUndefined()
    await buttonByText(w, 'Atualizar').trigger('click')
    await flushPromises()
    expect(performUpdate).toHaveBeenCalledTimes(2)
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

  it.each([
    ['durante a contagem', null],
    ['com a pergunta dos itens pendentes aberta', 'Há 2 itens ...'],
  ])('texto digitado %s: pergunta do descarte antes de atualizar', async (_, message) => {
    let dirty = false
    const scope = effectScope()
    scope.run(() => trackUnsavedEdits(() => dirty))
    pendingPrompt.mockImplementation(async () => { if (!message) dirty = true; return message })
    const w = mountIt()
    await buttonByText(w, 'Atualizar').trigger('click')
    await flushPromises()
    if (message) {
      dirty = true
      await buttonByText(w, 'Atualizar agora').trigger('click')
      await flushPromises()
    }
    expect(performUpdate).not.toHaveBeenCalled()
    expect(w.text()).toContain('Há alterações não salvas')
    await buttonByText(w, 'Atualizar agora').trigger('click')
    expect(performUpdate).toHaveBeenCalledExactlyOnceWith(true)
    scope.stop()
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
