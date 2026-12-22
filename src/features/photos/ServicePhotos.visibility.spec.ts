import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ServicePhotos from './ServicePhotos.vue'

const api = vi.hoisted(() => ({ list: vi.fn(), setVisible: vi.fn() }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/offline/sync', () => ({ syncState: { sentCount: 0, lastSent: null } }))
vi.mock('@/features/offline/useOutbox', async () => {
  const { ref } = await import('vue')
  return { useOutbox: () => ({ byTarget: ref(new Map()) }) }
})
vi.mock('./api', () => ({
  listServicePhotos: api.list, photoStorage: { getSignedUrl: vi.fn(async () => 'blob:foto') }, setPhotoVisibility: api.setVisible,
}))
vi.mock('./offline', () => ({ localThumbUrl: vi.fn(), PHOTO_OP: 'photo' }))

const photo = (visible: boolean) => ({ id: 'f1', visible_to_client: visible, has_original: false, created_at: '2026-12-01T12:00:00Z', description: 'Foto DEMONSTRATIVA' })
const props = { orgId: 'o', projectId: 'p', nodeId: 'n', nodeName: 'Reboco', canCapture: false, manage: true }
const online = (value: boolean) => Object.defineProperty(navigator, 'onLine', { value, configurable: true })

beforeEach(() => { api.list.mockReset(); api.setVisible.mockReset(); online(true) })
afterEach(() => online(true))

it('dois cliques em "Mostrar ao cliente" enviam uma vez só e a tela diz o que foi enviado', async () => {
  api.list.mockResolvedValue([photo(false)])
  let answer = () => {}
  api.setVisible.mockImplementation(() => new Promise<void>((resolve) => { answer = resolve }))
  const view = mount(ServicePhotos, { props })
  await flushPromises()
  const button = () => view.findAll('button').find((item) => /do cliente|ao cliente/.test(item.text()))!
  await button().trigger('click')
  await button().trigger('click')
  expect(api.setVisible).toHaveBeenCalledTimes(1)
  expect(api.setVisible).toHaveBeenCalledWith('f1', true)
  answer()
  await flushPromises()
  expect(button().text()).toBe('Ocultar do cliente')
  view.unmount()
})

it('galeria aberta sem internet carrega as fotos quando a rede volta', async () => {
  online(false)
  api.list.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  api.list.mockResolvedValue([photo(true)])
  const view = mount(ServicePhotos, { props })
  await flushPromises()
  expect(view.text()).toContain('Sem conexão')
  expect(view.text()).not.toContain('Ocultar do cliente')
  online(true)
  window.dispatchEvent(new Event('online'))
  await flushPromises()
  expect(api.list).toHaveBeenCalledTimes(2)
  expect(view.text()).toContain('Ocultar do cliente')
  view.unmount()
})
