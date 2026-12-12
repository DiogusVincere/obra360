import { mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import LoadFailureNotice from './LoadFailureNotice.vue'
import { installLoadFailureHandlers, isLoadError, loadNotice, RELOAD_KEY, showBootFailure } from './loadFailure'

const CHUNK = new TypeError('Failed to fetch dynamically imported module: https://x/assets/a.js')
const OPENING = { matched: [] }
const SCREEN = { matched: [{}] }

function setup({ online = true, blocked = false } = {}) {
  const data = new Map<string, string>()
  const state = { online }
  const reload = vi.fn()
  const show = vi.fn()
  let fail!: (error: unknown, to: typeof SCREEN, from: typeof SCREEN | typeof OPENING) => void
  let after!: (to: typeof SCREEN, from: typeof SCREEN, failure?: unknown) => void
  installLoadFailureHandlers({ onError: (h) => { fail = h }, afterEach: (h) => { after = h } }, show, {
    storage: () => {
      if (blocked) throw new Error('bloqueado')
      return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
    },
    online: () => state.online,
    reload,
  })
  return { data, state, reload, show, fail: (from: typeof SCREEN | typeof OPENING, error: unknown = CHUNK) => fail(error, SCREEN, from),
    arrive: (failure?: unknown) => after(SCREEN, SCREEN, failure) }
}

beforeEach(() => { loadNotice.value = null })

it('reconhece erro de download de chunk e ignora os demais', () => {
  expect(isLoadError(CHUNK)).toBe(true)
  expect(isLoadError(new Error('error loading dynamically imported module'))).toBe(true)
  expect(isLoadError(new Error('Importing a module script failed.'))).toBe(true)
  expect(isLoadError(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true)
  // Rede que devolve HTML com 200 no lugar do chunk (portal de Wi-Fi), no Safari.
  expect(isLoadError(new TypeError("'text/html' is not a valid JavaScript MIME type."))).toBe(true)
  expect(isLoadError(new Error('Cannot read properties of undefined'))).toBe(false)
  // Consulta ao servidor sem rede não é falha de chunk.
  expect(isLoadError(new TypeError('Failed to fetch'))).toBe(false)
  expect(isLoadError(undefined)).toBe(false)
})

it.each([true, false])('com tela aberta (rede: %s): não recarrega nem desmonta; avisa a cada falha e some ao navegar', (online) => {
  const t = setup({ online })
  t.fail(SCREEN)
  expect(loadNotice.value).toEqual({ id: 1, online })
  t.fail(SCREEN)
  expect(loadNotice.value).toEqual({ id: 2, online })
  expect(t.reload).not.toHaveBeenCalled()
  expect(t.show).not.toHaveBeenCalled()
  t.arrive(new Error('navegação cancelada'))
  expect(loadNotice.value).not.toBeNull()
  t.arrive()
  expect(loadNotice.value).toBeNull()
})

it('primeira rota com rede: recarrega uma vez por sessão; se repetir, mostra a tela de falha', () => {
  const t = setup()
  t.fail(OPENING)
  expect(t.data.get(RELOAD_KEY)).toBe('1')
  expect(t.reload).toHaveBeenCalledTimes(1)
  expect(t.show).not.toHaveBeenCalled()
  t.fail(OPENING)
  expect(t.reload).toHaveBeenCalledTimes(1)
  expect(t.show).toHaveBeenCalledExactlyOnceWith('download')
  expect(loadNotice.value).toBeNull()
})

it('primeira rota sem rede: tela de falha direto, sem gastar a recarga da sessão', () => {
  const t = setup({ online: false })
  t.fail(OPENING)
  expect(t.reload).not.toHaveBeenCalled()
  expect(t.show).toHaveBeenCalledTimes(1)
  expect(t.data.has(RELOAD_KEY)).toBe(false)
})

it('primeira rota sem sessionStorage: não recarrega (evita laço) e mostra a falha', () => {
  const t = setup({ blocked: true })
  t.fail(OPENING)
  expect(t.reload).not.toHaveBeenCalled()
  expect(t.show).toHaveBeenCalledTimes(1)
})

it('primeira rota com outro erro (exceção no módulo da tela): tela de falha, sem recarga automática', () => {
  const t = setup()
  const error = new Error('erro da tela')
  t.fail(OPENING, error)
  expect(t.show).toHaveBeenCalledExactlyOnceWith(error)
  expect(t.reload).not.toHaveBeenCalled()
  expect(t.data.has(RELOAD_KEY)).toBe(false)
})

it('o aviso acompanha a rede: volta ou cai sem novo toque', () => {
  const t = setup({ online: false })
  window.dispatchEvent(new Event('online'))
  expect(loadNotice.value).toBeNull()
  t.fail(SCREEN)
  t.state.online = true
  window.dispatchEvent(new Event('online'))
  expect(loadNotice.value).toEqual({ id: 1, online: true })
  t.state.online = false
  window.dispatchEvent(new Event('offline'))
  expect(loadNotice.value).toEqual({ id: 1, online: false })
})

it('tela de falha: usa a do boot-guard; sem ele, mostra um texto em vez da página vazia', () => {
  const host = window as unknown as { __obra360BootFailure?: (reason: unknown) => void }
  const root = document.createElement('div')
  const unmount = vi.fn()
  host.__obra360BootFailure = vi.fn()
  showBootFailure(unmount, 'download', root)
  expect(host.__obra360BootFailure).toHaveBeenCalledExactlyOnceWith('download')
  expect(root.textContent).toBe('')
  delete host.__obra360BootFailure
  showBootFailure(unmount, 'download', root)
  expect(root.textContent).toContain('Não foi possível abrir o app')
  expect(unmount).toHaveBeenCalledTimes(2)
})

it('só a falha de rota conta: chunk opcional (fonte, fila) e erro comum não recarregam, não avisam nem trocam a tela', () => {
  const t = setup()
  const event = new Event('vite:preloadError', { cancelable: true })
  window.dispatchEvent(event)
  t.fail(SCREEN, new Error('erro da tela'))
  expect(event.defaultPrevented).toBe(false)
  expect(loadNotice.value).toBeNull()
  expect(t.reload).not.toHaveBeenCalled()
  expect(t.show).not.toHaveBeenCalled()
})

it('aviso: anunciado como alerta; sem rede não oferece recarregar, com rede oferece', async () => {
  loadNotice.value = { id: 1, online: false }
  const view = mount(LoadFailureNotice)
  expect(view.get('[role="alert"]').text()).toContain('Tente de novo quando a internet voltar')
  expect(view.text()).not.toContain('Recarregar')
  loadNotice.value = { id: 2, online: true }
  await view.vm.$nextTick()
  expect(view.text()).toContain('Recarregar a página')
  await view.findAll('button')[1]!.trigger('click')
  expect(view.find('[role="alert"]').exists()).toBe(false)
})
