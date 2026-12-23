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
const api = vi.hoisted(() => ({ listServicePhotos: vi.fn(async (): Promise<unknown[]> => []), setPhotoVisibility: vi.fn() }))
vi.mock('./api', () => ({ ...api, photoStorage: {} }))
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

it('"Ocultar do cliente" avisa que a foto continua nos relatórios já publicados e não oculta se a pessoa desiste', async () => {
  api.listServicePhotos.mockResolvedValueOnce([{ id: 'foto', captured_at: null, uploaded_at: '2026-12-01T12:00:00Z',
    author_id: 'user', description: 'Foto DEMONSTRATIVA', location_text: null, is_hidden_work: false,
    visible_to_client: true, width: null, height: null, has_original: false }])
  const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false)
  const view = mount(ServicePhotos, { props: { orgId: 'o', projectId: 'p', nodeId: 'n', nodeName: 'Reboco', canCapture: false, manage: true } })
  await flushPromises()
  await view.findAll('button').find((b) => b.text() === 'Ocultar do cliente')!.trigger('click')
  expect(ask.mock.calls[0]![0]).toContain('continua nos relatórios já publicados')
  expect(ask.mock.calls[0]![0]).toContain('"Retirar do portal"')
  expect(api.setPhotoVisibility).not.toHaveBeenCalled()
  ask.mockRestore()
  view.unmount()
})
