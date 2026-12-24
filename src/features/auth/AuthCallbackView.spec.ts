import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import AuthCallbackView from './AuthCallbackView.vue'

const h = vi.hoisted(() => ({ getSession: vi.fn(), replace: vi.fn(), signOut: vi.fn(), failed: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => ({ replace: h.replace }), useRoute: () => ({ path: '/auth/callback', query: {} }) }))
vi.mock('@/services/supabase', () => ({ supabase: { auth: { getSession: h.getSession } } }))
vi.mock('./session', () => ({ useSessionStore: () => ({ signOut: h.signOut }) }))
vi.mock('./callbackFailure', () => ({ callbackFailed: h.failed, maskEmail: () => 'p***@example.com', preExchange: () => ({}) }))
vi.mock('./next', () => ({ consumeNext: () => '/' }))

const mountView = () => mount(AuthCallbackView, { global: { stubs: { RouterLink: { template: '<a class="link"><slot /></a>' } } }, attachTo: document.body })

beforeEach(() => {
  vi.resetAllMocks()
  h.failed.mockReturnValue(false)
})

it('sem sessão: "Entrando…" e o erro usam regiões que já existiam vazias, e o foco vai ao erro', async () => {
  h.getSession.mockResolvedValue({ data: { session: null } })
  const view = mountView()
  const status = view.get('div[role="status"]')
  const alert = view.get('div[role="alert"]')
  expect(status.text()).toContain('Entrando')
  expect(alert.text()).toBe('')
  await flushPromises()
  expect(status.text()).toBe('')
  expect(alert.text()).toContain('Link inválido ou expirado')
  expect(document.activeElement).toBe(alert.get('p').element)
  // A saída é um link com a classe .link (44 px), fora do parágrafo do aviso.
  expect(view.findAll('.actions .link').map((item) => item.text())).toEqual(['Pedir novo link'])
  view.unmount()
})

it('link vencido com outra conta aberta: o aviso recebe o foco e as duas saídas aparecem', async () => {
  h.getSession.mockResolvedValue({ data: { session: { user: { id: 'u', email: 'pessoa@example.com' } } } })
  h.failed.mockReturnValue(true)
  const view = mountView()
  await flushPromises()
  const alert = view.get('div[role="alert"]')
  expect(alert.text()).toContain('continua aberta neste aparelho')
  expect(document.activeElement).toBe(alert.get('p').element)
  expect(view.findAll('.actions .link').map((item) => item.text())).toEqual(['Continuar nesta conta', 'Sair desta conta e pedir outro link'])
  // Só este caminho pede para manter o destino do convite; o resto do app sai apagando.
  await view.findAll('button').find((b) => b.text().startsWith('Sair desta conta'))!.trigger('click')
  expect(h.signOut).toHaveBeenCalledWith({ keepNext: true })
  view.unmount()
})
