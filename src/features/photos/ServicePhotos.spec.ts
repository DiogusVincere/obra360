import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import ServicePhotos from './ServicePhotos.vue'

vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/offline/sync', () => ({ syncState: { sentCount: 0, lastSent: null } }))
vi.mock('@/features/offline/useOutbox', async () => {
  const { ref } = await import('vue')
  return { useOutbox: () => ({ byTarget: ref(new Map()) }) }
})
vi.mock('./api', () => ({ listServicePhotos: async () => [], photoStorage: {}, setPhotoVisibility: vi.fn() }))
vi.mock('./offline', () => ({ localThumbUrl: vi.fn(), PHOTO_OP: 'photo' }))
const capture = vi.hoisted(() => vi.fn(async (): Promise<{ kind: string; text: string; photoId?: string }> => ({ kind: 'notice', text: 'Foto enviada.' })))
vi.mock('./useCapture', async () => {
  const { ref } = await import('vue')
  return { useCapture: () => ({ working: ref(false), capture }) }
})

it('local digitado conta como não salvo até ir com uma foto; mantido para a próxima, não conta', async () => {
  const view = mount(ServicePhotos, { props: { orgId: 'o', projectId: 'p', nodeId: 'n', nodeName: 'Reboco', canCapture: true, manage: true } })
  await flushPromises()
  const place = view.findAll('input')[0]!
  await place.setValue('Parede 1 DEMONSTRATIVA')
  expect(hasUnsavedEdits()).toBe(true)
  await view.get('input[type="file"]').trigger('change')
  await flushPromises()
  expect(place.element.value).toBe('Parede 1 DEMONSTRATIVA')
  expect(hasUnsavedEdits()).toBe(false)
  await place.setValue('Parede 2 DEMONSTRATIVA')
  expect(hasUnsavedEdits()).toBe(true)
  view.unmount()
})

it('descrição escrita durante o envio fica para a próxima foto', async () => {
  let sent = () => {}
  capture.mockImplementationOnce(() => new Promise((resolve) => { sent = () => resolve({ kind: 'notice', text: 'Foto enviada.' }) }))
  const view = mount(ServicePhotos, { props: { orgId: 'o', projectId: 'p', nodeId: 'n', nodeName: 'Reboco', canCapture: true, manage: true } })
  await flushPromises()
  const description = view.findAll('input')[1]!
  await description.setValue('Foto 1 DEMONSTRATIVA')
  await view.get('input[type="file"]').trigger('change')
  await description.setValue('Foto 2 DEMONSTRATIVA')
  sent()
  await flushPromises()
  expect(description.element.value).toBe('Foto 2 DEMONSTRATIVA')
  view.unmount()
})

it.each([['guardada na fila', 'foto', ''], ['não guardada', undefined, 'Foto 1 DEMONSTRATIVA']])('descrição de foto recusada e %s', async (_, photoId, left) => {
  capture.mockResolvedValueOnce({ kind: 'error', text: 'Recusada.', photoId })
  const view = mount(ServicePhotos, { props: { orgId: 'o', projectId: 'p', nodeId: 'n', nodeName: 'Reboco', canCapture: true, manage: true } })
  await flushPromises()
  const description = view.findAll('input')[1]!
  await description.setValue('Foto 1 DEMONSTRATIVA')
  await view.get('input[type="file"]').trigger('change')
  await flushPromises()
  expect(description.element.value).toBe(left)
  view.unmount()
})
