import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { syncState } from '@/features/offline/sync'
import ServicePhotos from './ServicePhotos.vue'

const api = vi.hoisted(() => ({ list: vi.fn(), setVisible: vi.fn(), reports: vi.fn(async (): Promise<unknown[]> => []) }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/offline/sync', async () => {
  const { reactive } = await import('vue')
  return { syncState: reactive({ sentCount: 0, lastSent: null as unknown }) }
})
vi.mock('@/features/offline/useOutbox', async () => {
  const { ref } = await import('vue')
  return { useOutbox: () => ({ byTarget: ref(new Map()) }) }
})
vi.mock('./api', () => ({
  listServicePhotos: api.list, photoStorage: { getSignedUrl: vi.fn(async () => 'blob:foto') }, setPhotoVisibility: api.setVisible,
  getNodeHiddenWork: async () => false, listPublishedReportsWithPhoto: api.reports,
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

it('recarga no meio do envio: a tela termina com o estado gravado, e o botão volta a ficar habilitado', async () => {
  api.list.mockResolvedValueOnce([photo(false)])
  let answer = () => {}
  api.setVisible.mockImplementation(() => new Promise<void>((resolve) => { answer = resolve }))
  const view = mount(ServicePhotos, { props })
  await flushPromises()
  const button = () => view.findAll('button').find((item) => /do cliente|ao cliente/.test(item.text()))!
  await button().trigger('click')
  expect(button().attributes('disabled')).toBeDefined()
  // Uma recarga troca a lista (objetos novos) antes de o envio responder, lendo ainda o estado antigo (objetos novos, visibilidade antiga).
  api.list.mockResolvedValue([photo(false)])
  syncState.lastSent = { type: 'photo', target_id: 'n' }
  syncState.sentCount++
  await flushPromises()
  answer()
  await flushPromises()
  expect(button().text()).toBe('Ocultar do cliente')
  expect(button().attributes('disabled')).toBeUndefined()
  view.unmount()
})

it('erro no envio: a tela não muda e o botão volta a ficar habilitado', async () => {
  api.list.mockResolvedValue([photo(false)])
  api.setVisible.mockRejectedValue(new Error('Sem permissão'))
  const view = mount(ServicePhotos, { props })
  await flushPromises()
  const button = () => view.findAll('button').find((item) => /do cliente|ao cliente/.test(item.text()))!
  await button().trigger('click')
  await flushPromises()
  expect(button().text()).toBe('Mostrar ao cliente')
  expect(button().attributes('disabled')).toBeUndefined()
  view.unmount()
})

it('botões repetidos por foto dizem de qual foto se trata, começando pelo texto visível', async () => {
  api.list.mockResolvedValue([{ ...photo(false), has_original: true }, { ...photo(true), id: 'f2', description: null, has_original: true, captured_at: '2026-12-02T15:30:00Z' }])
  const view = mount(ServicePhotos, { props })
  await flushPromises()
  const botoes = view.findAll('button').filter((item) => /cliente$|^Original$/.test(item.text()))
  const nomes = botoes.map((item) => item.attributes('aria-label'))
  expect(new Set(nomes).size).toBe(nomes.length)
  expect(nomes).toContain('Mostrar ao cliente: foto Foto DEMONSTRATIVA')
  expect(nomes).toContain('Original: foto Foto DEMONSTRATIVA')
  // Sem descrição: pela data e hora.
  expect(nomes.find((nome) => nome?.startsWith('Ocultar do cliente: foto '))).toMatch(/2026|02\/12/)
  for (const botao of botoes) expect(botao.attributes('aria-label')!.startsWith(botao.text())).toBe(true)
  view.unmount()
})
