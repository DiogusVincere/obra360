import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { formatDateTime } from '@/shared/lib/format'
import EvidencePhotos from './EvidencePhotos.vue'

const h = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/features/photos/api', () => ({
  listServicePhotos: h.list, photoStorage: { getSignedUrl: async (id: string) => `https://x/${id}` },
}))
vi.mock('@/features/photos/PhotoButton.vue', () => ({ default: { render: () => null } }))

const before = '2026-12-01T12:00:00Z'
const after = '2026-12-10T12:00:00Z'
const photos = [
  { id: 'depois', captured_at: after, uploaded_at: after },
  { id: 'antes', captured_at: null, uploaded_at: before },
]
const open = (selected: string[], nodeId = 'node') => mount(EvidencePhotos, {
  props: { orgId: 'org', projectId: 'obra', nodeId, nodeName: 'Serviço', label: 'Fotos', selected, editable: false, removable: false },
})

beforeEach(() => { vi.resetAllMocks(); h.list.mockResolvedValue(photos) })

it('mostra a data de cada foto, no texto alternativo também, da mais antiga para a mais nova', async () => {
  const view = open(['depois', 'antes'])
  await flushPromises()
  const items = view.findAll('li')
  expect(items.map((li) => li.text())).toEqual([formatDateTime(before), formatDateTime(after)])
  expect(items.map((li) => li.get('img').attributes('alt'))).toEqual(
    [`Foto anexada de ${formatDateTime(before)}`, `Foto anexada de ${formatDateTime(after)}`])
})

it('blocos do mesmo serviço fazem uma consulta só; sem foto, nenhuma', async () => {
  open(['antes'])
  open(['depois'])
  open([], 'outro')
  await flushPromises()
  expect(h.list).toHaveBeenCalledExactlyOnceWith('node')
})

it('sem conseguir as datas, as fotos continuam na tela, na ordem recebida', async () => {
  h.list.mockRejectedValue(new TypeError('Failed to fetch'))
  const view = open(['depois', 'antes'])
  await flushPromises()
  expect(view.findAll('img').map((img) => img.attributes('src'))).toEqual(['https://x/depois', 'https://x/antes'])
  expect(view.get('img').attributes('alt')).toBe('Foto anexada')
})
