// Trocar de empresa ou obra na mesma tela: o texto digitado em uma não pode aparecer na outra.
import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { h, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { hasUnsavedEdits, trackUnsavedEdits } from '@/shared/lib/unsavedEdits'
import App from './App.vue'
import { performUpdate, resetPwaForTests } from './pwa'

vi.mock('@/shared/config', () => ({ config: { appName: 'App DEMONSTRATIVO' } }))
const signOut = vi.hoisted(() => vi.fn())
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' }, signOut }) }))
vi.mock('@/features/offline/lazy', async (original) => ({ ...await original<object>(), pendingOpsCount: async () => 0 }))
vi.mock('@/features/platform/api', () => ({ isPlatformAdmin: async () => false }))
vi.mock('@/features/offline/SyncIndicator.vue', () => ({ default: { render: () => null } }))
vi.mock('@/shared/ui/AnnouncementsBar.vue', () => ({ __esModule: true, default: { render: () => null } }))

it('outra obra ou empresa abre a tela limpa; mudança de query mantém o texto', async () => {
  const Form = {
    setup() {
      const text = ref('')
      trackUnsavedEdits(() => !!text.value)
      return () => h('input', { value: text.value, onInput: (e: Event) => { text.value = (e.target as HTMLInputElement).value } })
    },
  }
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/org/:orgId/membros', component: Form }, { path: '/org/:orgId/obras/:projectId/qualidade', component: Form },
    { path: '/', component: { render: () => null } }, { path: '/perfil', component: { render: () => null } },
  ] })
  await router.push('/org/a/obras/1/qualidade')
  const view = mount(App, { global: { plugins: [router] } })
  const type = () => view.get('input').setValue('Texto DEMONSTRATIVO')
  const value = () => view.get('input').element.value

  await type()
  await router.push('/org/a/obras/1/qualidade?x=1')
  expect(value()).toBe('Texto DEMONSTRATIVO')
  expect(hasUnsavedEdits()).toBe(true)
  await router.push('/org/a/obras/2/qualidade')
  expect(value()).toBe('')
  expect(hasUnsavedEdits()).toBe(false)

  await router.push('/org/a/membros')
  await type()
  await router.push('/org/b/membros')
  expect(value()).toBe('')
  expect(hasUnsavedEdits()).toBe(false)
  view.unmount()
})

it('app recarregando: a tela fica inerte e volta ao normal se a recarga não acontecer', async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:rest(.*)*', component: { render: () => h('input') } }] })
  await router.push('/')
  const view = mount(App, { global: { plugins: [router] } })
  const inert = () => view.get('input').element.closest('[inert]') !== null
  expect(inert()).toBe(false)
  await performUpdate()
  await view.vm.$nextTick()
  expect(inert()).toBe(true)
  expect(view.text()).toContain('Atualizando o app…')
  resetPwaForTests()
  await view.vm.$nextTick()
  expect(inert()).toBe(false)
  view.unmount()
})

it('"Sair" com texto não salvo pergunta antes; cancelar mantém a sessão e a tela', async () => {
  const Form = {
    setup() {
      const text = ref('')
      trackUnsavedEdits(() => !!text.value)
      return () => h('input', { value: text.value, onInput: (e: Event) => { text.value = (e.target as HTMLInputElement).value } })
    },
  }
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:rest(.*)*', component: Form }] })
  await router.push('/org/a/obras/1/qualidade')
  const view = mount(App, { global: { plugins: [router] } })
  const leave = () => view.findAll('button').find((b) => b.text() === 'Sair')!.trigger('click')
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await view.get('input').setValue('Texto DEMONSTRATIVO')
  await leave()
  await flushPromises()
  expect(confirm).toHaveBeenCalledOnce()
  expect(signOut).not.toHaveBeenCalled()
  expect(view.get('input').element.value).toBe('Texto DEMONSTRATIVO')

  confirm.mockReturnValue(true)
  await leave()
  await flushPromises()
  expect(signOut).toHaveBeenCalledOnce()
  confirm.mockRestore()
  view.unmount()
})
