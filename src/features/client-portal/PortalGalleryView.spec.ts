import { flushPromises, mount } from '@vue/test-utils'
import { computed } from 'vue'
import { expect, it, vi } from 'vitest'
import PortalGalleryView from './PortalGalleryView.vue'
import { PORTAL_PROJECT_KEY } from './context'

const list = vi.hoisted(() => vi.fn())
vi.mock('./api', async (original) => ({ ...await original<typeof import('./api')>(), listPortalPhotos: list }))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({ replace: vi.fn() }) }))

const photo = { attachment_id: 'a1', wbs_node_id: 'n1', service_name: 'Serviço oculto DEMONSTRATIVO', group_id: '00000000-0000-4000-8000-000000000001',
  group_name: 'Etapa só nos ocultos DEMONSTRATIVA', captured_at: null, uploaded_at: null, description: null, location_text: null,
  is_hidden_work: true, width: null, height: null }

it('com "Serviços ocultos" ligado, a etapa de uma foto exibida aparece no seletor mesmo fora do snapshot e da lista sem ocultos', async () => {
  list.mockImplementation(async (input: { hiddenOnly?: boolean }) => input.hiddenOnly
    ? { items: [photo], totalCount: 1, hiddenCount: 1 } : { items: [], totalCount: 0, hiddenCount: 1 })
  const project = computed(() => ({ project_id: '00000000-0000-4000-8000-0000000000aa', published_snapshot: { nodes: [] } }) as never)
  const view = mount(PortalGalleryView, {
    global: { provide: { [PORTAL_PROJECT_KEY as symbol]: { project, openHiddenWorkHelp: vi.fn(), announce: vi.fn() } },
      stubs: { PhotoLightbox: true, PortalBadge: true, PortalPhotoThumb: true, RouterLink: true } },
  })
  await flushPromises()
  expect(view.findAll('#portal-gallery-group option').map((o) => o.text())).toEqual(['Todas as etapas'])
  await view.get('.portal-chip--hidden').trigger('click')
  await flushPromises()
  expect(view.findAll('#portal-gallery-group option').map((o) => o.text())).toContain('Etapa só nos ocultos DEMONSTRATIVA')
  view.unmount()
})
