import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import ServicePhotos from './ServicePhotos.vue'

vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/offline/sync', () => ({ syncState: { sentCount: 0, lastSent: null } }))
vi.mock('@/features/offline/useOutbox', async () => {
  const { ref } = await import('vue')
  return { useOutbox: () => ({ byTarget: ref(new Map()) }) }
})
const photo = (n: number) => ({ id: `f${n}`, captured_at: '2026-12-03T12:15:00Z', uploaded_at: '2026-12-03T12:16:00Z', author_id: 'a',
  description: `Foto ${n} DEMONSTRATIVA`, location_text: null, is_hidden_work: false, visible_to_client: false, width: 10, height: 10, has_original: false })
const state = vi.hoisted(() => ({ active: 0, peak: 0, calls: [] as string[], release: [] as (() => void)[] }))
const api = vi.hoisted(() => ({ listServicePhotos: vi.fn(async (): Promise<unknown[]> => []), setPhotoVisibility: vi.fn(),
  getNodeHiddenWork: vi.fn(async (): Promise<boolean | null> => false), listPublishedReportsWithPhoto: vi.fn(async (): Promise<unknown[]> => []) }))
vi.mock('./api', () => ({ ...api, photoStorage: {
  getSignedUrl: (id: string) => {
    state.calls.push(id)
    state.active++
    state.peak = Math.max(state.peak, state.active)
    return new Promise<string>((resolve) => { state.release.push(() => { state.active--; resolve(`blob:${id}`) }) })
  },
} }))
vi.mock('./offline', () => ({ localThumbUrl: vi.fn(), PHOTO_OP: 'photo' }))
vi.mock('./useCapture', async () => {
  const { ref } = await import('vue')
  return { useCapture: () => ({ working: ref(false), capture: vi.fn() }) }
})

/** Solta as miniaturas pendentes até a fila esvaziar. */
async function drain() {
  for (let i = 0; i < 20; i++) {
    await flushPromises()
    const next = state.release.splice(0)
    if (!next.length) return
    next.forEach((release) => release())
  }
}

it('miniaturas: só as 12 primeiras, no máximo 4 ao mesmo tempo; "Ver mais fotos" pede as seguintes', async () => {
  api.listServicePhotos.mockResolvedValue(Array.from({ length: 30 }, (_, n) => photo(n)))
  const view = mount(ServicePhotos, { props: { orgId: 'o', projectId: 'p', nodeId: 'n', nodeName: 'Reboco', canCapture: false, manage: false } })
  await drain()
  expect(state.calls).toHaveLength(12)
  expect(state.peak).toBeLessThanOrEqual(4)
  expect(view.findAll('li').filter((li) => li.text().includes('DEMONSTRATIVA'))).toHaveLength(12)
  const more = view.findAll('button').find((b) => b.text().startsWith('Ver mais fotos'))!
  expect(more.text()).toContain('18 restantes')
  await more.trigger('click')
  await drain()
  expect(state.calls).toHaveLength(24)
  expect(state.peak).toBeLessThanOrEqual(4)
  view.unmount()
})
