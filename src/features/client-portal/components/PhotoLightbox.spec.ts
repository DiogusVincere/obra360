import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import type { PortalPhotoItem } from '../api'
import { portalStorage } from '../storage'
import PhotoLightbox from './PhotoLightbox.vue'

vi.mock('@/services/supabase', () => ({ supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } } }))
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))

// Fotos DEMONSTRATIVO; só os campos que o lightbox lê.
const photo = (id: string) => ({ attachment_id: id, description: `Foto ${id} DEMONSTRATIVA`, service_name: 'Serviço',
  group_name: null, location_text: null, captured_at: '2026-12-01T12:00:00Z', uploaded_at: '2026-12-01T12:00:00Z' }) as unknown as PortalPhotoItem

afterEach(() => vi.restoreAllMocks())

it('lista relida com foto nova antes da aberta mantém a mesma foto', async () => {
  vi.spyOn(portalStorage, 'getPhotoSignedUrl').mockResolvedValue('blob:foto')
  const view = mount(PhotoLightbox, { props: { photos: [photo('a'), photo('b')], index: 1, open: false } })
  await view.setProps({ open: true })
  await flushPromises()
  await view.setProps({ photos: [photo('nova'), photo('a'), photo('b')] })
  expect(view.emitted('update:index')).toEqual([[2]])
  expect(view.emitted('close')).toBeUndefined()
  view.unmount()
})

it('foto aberta que saiu da lista relida fecha o lightbox', async () => {
  vi.spyOn(portalStorage, 'getPhotoSignedUrl').mockResolvedValue('blob:foto')
  const view = mount(PhotoLightbox, { props: { photos: [photo('a'), photo('b')], index: 1, open: false } })
  await view.setProps({ open: true })
  await flushPromises()
  await view.setProps({ photos: [photo('a')] })
  expect(view.emitted('close')).toHaveLength(1)
  view.unmount()
})
