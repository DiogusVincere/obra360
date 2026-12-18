// Sair sem rede no Safari (WebKit): a página não troca e a antiga fica aberta. Nada da conta anterior pode continuar nela.
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { leavePage, resetTransitionForTests, STUCK_MS, stuckUrl, switching } from '@/features/auth/transition'
import App from './App.vue'

const goTo = vi.hoisted(() => vi.fn())
vi.mock('@/shared/config', () => ({ config: { appName: 'App DEMONSTRATIVO' } }))
vi.mock('@/features/auth/navigation', () => ({ goTo }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user', email: 'pessoa@example.com' } }) }))
vi.mock('@/features/platform/api', () => ({ isPlatformAdmin: async () => false }))
vi.mock('@/shared/ui/AnnouncementsBar.vue', () => ({ __esModule: true, default: { render: () => null } }))

const online = vi.spyOn(navigator, 'onLine', 'get')
beforeEach(() => { vi.useFakeTimers(); goTo.mockReset(); online.mockReturnValue(false) })
afterEach(() => { vi.useRealTimers(); resetTransitionForTests() })

async function leaving(url: string) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<p>Obra DEMONSTRATIVO</p>' } }] })
  await router.push('/')
  const view = mount(App, { global: { plugins: [router] } })
  switching.value = true
  leavePage(url)
  await vi.advanceTimersByTimeAsync(STUCK_MS - 1)
  expect(view.text()).toContain('Trocando de conta…')
  expect(view.find('button.link').element.closest('[inert]')).not.toBeNull()
  await vi.advanceTimersByTimeAsync(1)
  return view
}

it('a página não troca: tira a tela anterior do documento, avisa e tenta de novo sem trazê-la de volta', async () => {
  const view = await leaving('/entrar')
  const onlyExit = () => {
    expect(view.text()).toContain('Sessão encerrada. Sem internet para abrir a entrada.')
    expect(view.html()).not.toMatch(/Obra DEMONSTRATIVO|pessoa@example\.com/)
  }
  onlyExit()
  expect(view.get('[role="status"]').text()).toContain('Sessão encerrada.')

  await view.get('button').trigger('click')
  expect(goTo.mock.calls).toEqual([['/entrar'], ['/entrar']])
  expect(view.get('button').text()).toBe('Tentando…')
  onlyExit()
  // Tocar de novo durante a tentativa não recomeça a navegação: em rede lenta, a página nunca abriria.
  await vi.advanceTimersByTimeAsync(STUCK_MS - 1)
  await view.get('button').trigger('click')
  expect(goTo).toHaveBeenCalledTimes(2)
  expect(view.get('button').attributes('aria-disabled')).toBe('true')
  await vi.advanceTimersByTimeAsync(1)
  expect(view.get('button').text()).toBe('Tentar novamente')
  onlyExit()

  // Com rede, mas lenta: não culpa a internet.
  online.mockReturnValue(true)
  await view.get('button').trigger('click')
  expect(view.text()).toContain('Sessão encerrada. A entrada ainda não abriu.')
  view.unmount()
})

it('nova saída durante a espera: vale só o prazo da última', async () => {
  leavePage('/entrar')
  await vi.advanceTimersByTimeAsync(STUCK_MS - 1)
  leavePage('/')
  await vi.advanceTimersByTimeAsync(STUCK_MS - 1)
  expect(stuckUrl.value).toBe('')
  await vi.advanceTimersByTimeAsync(1)
  expect(stuckUrl.value).toBe('/')
})

it('outra conta assumiu o aparelho: não diz que a pessoa saiu', async () => {
  const view = await leaving('/')
  expect(view.text()).toContain('A conta mudou neste aparelho.')
  expect(view.text()).not.toContain('Sessão encerrada')
  view.unmount()
})
