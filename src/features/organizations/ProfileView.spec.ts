import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import ProfileView from './ProfileView.vue'

const api = vi.hoisted(() => ({ getMyProfile: vi.fn(), updateMyProfile: vi.fn() }))
vi.mock('./api', () => api)
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))

it('perfil que não carrega: sem formulário (não apaga o registro profissional) e "Tentar de novo" carrega', async () => {
  api.getMyProfile.mockRejectedValueOnce(new Error('Failed to fetch'))
  api.getMyProfile.mockResolvedValueOnce({ full_name: 'Pessoa DEMONSTRATIVA', professional_council: 'CREA', council_number: '123', council_uf: 'SP' })
  const view = mount(ProfileView)
  await flushPromises()
  expect(view.find('form').exists()).toBe(false)
  expect(view.get('[role="alert"]').text()).toContain('Sem conexão')
  await view.findAll('button').find((b) => b.text() === 'Tentar de novo')!.trigger('click')
  await flushPromises()
  expect(view.find('form').exists()).toBe(true)
  expect((view.get('#perfil-nome').element as HTMLInputElement).value).toBe('Pessoa DEMONSTRATIVA')
  expect(view.get('[role="alert"]').text()).toBe('')
  expect(api.updateMyProfile).not.toHaveBeenCalled()
  view.unmount()
})
