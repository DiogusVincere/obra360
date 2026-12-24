import { flushPromises, mount } from '@vue/test-utils'
import { computed, reactive, ref } from 'vue'
import { beforeEach, expect, it, vi } from 'vitest'
import type { PortalDocumentItem, PortalProjectDetail } from './api'
import { PORTAL_PROJECT_KEY } from './context'
import PortalDocumentsView from './PortalDocumentsView.vue'
import PortalGalleryView from './PortalGalleryView.vue'
import PortalProjectLayout from './PortalProjectLayout.vue'
import PortalProjectSummaryView from './PortalProjectSummaryView.vue'
import PortalProjectsView from './PortalProjectsView.vue'
import PortalTimelineView from './PortalTimelineView.vue'
import { portalStorage } from './storage'

// Dados DEMONSTRATIVO; as RPCs do portal ficam simuladas.
const api = vi.hoisted(() => ({
  getPortalProject: vi.fn(),
  listPortalProjects: vi.fn(),
  listPortalDocuments: vi.fn(),
  listPortalPhotos: vi.fn(),
  listPortalUpdates: vi.fn(),
}))
const route = vi.hoisted(() => ({ value: null as unknown as { name: string; query: Record<string, string> } }))
vi.mock('@/services/supabase', () => ({ supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } } }))
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))
vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), ...api }))
vi.mock('vue-router', async (original) => ({
  ...(await original<typeof import('vue-router')>()),
  useRoute: () => route.value,
}))
vi.mock('./storage', async (original) => ({
  ...(await original<typeof import('./storage')>()),
  prefetchPortalCovers: vi.fn(() => Promise.resolve()),
}))

const OBRA = '00000000-0000-4000-8000-000000000001'
const project = (progress: number) => ({ project_id: OBRA, project_name: 'Obra DEMONSTRATIVO', progress }) as unknown as PortalProjectDetail
const doc = (attachment: string, version: number): PortalDocumentItem => ({ document_id: 'doc', title: 'Memorial DEMONSTRATIVO',
  category: 'project' as PortalDocumentItem['category'], version_id: `v${version}`, version, attachment_id: attachment,
  published_at: '2026-12-01T12:00:00Z' })
const showTab = () => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  document.dispatchEvent(new Event('visibilitychange'))
}
const withProject = (data: PortalProjectDetail) => ({
  global: {
    provide: { [PORTAL_PROJECT_KEY as symbol]: { project: computed(() => data), openHiddenWorkHelp: vi.fn(), announce: vi.fn() } },
    stubs: { RouterLink: true, PortalPhotoThumb: true, PhotoLightbox: true, PortalAcknowledgment: true },
  },
})

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset()
  route.value = reactive({ name: 'portal-project-summary', query: {} })
})

it('obra aberta: trocar de aba e voltar à aba do navegador recarregam o avanço publicado', async () => {
  api.getPortalProject.mockResolvedValueOnce(project(10)).mockResolvedValueOnce(project(40)).mockResolvedValueOnce(project(55))
  const view = mount(PortalProjectLayout, { props: { projectId: OBRA }, shallow: true })
  await flushPromises()
  route.value.name = 'portal-project-stages'
  await flushPromises()
  expect(api.getPortalProject).toHaveBeenCalledTimes(2)
  showTab()
  await flushPromises()
  expect(api.getPortalProject).toHaveBeenCalledTimes(3)
  // Sem tela de carregamento no meio: a página continua montada enquanto atualiza.
  expect(view.find('[aria-label="Carregando obra"]').exists()).toBe(false)
  view.unmount()
})

it('Minhas obras: obra vinculada com a tela aberta aparece ao voltar à aba', async () => {
  const obra = (name: string) => ({ project_id: name, project_name: name, organization_name: 'Construtora DEMONSTRATIVO', status: 'in_progress', handover_on: null })
  api.listPortalProjects.mockResolvedValueOnce([obra('Obra A')]).mockResolvedValueOnce([obra('Obra A'), obra('Obra B')])
  const view = mount(PortalProjectsView, { global: { stubs: { RouterLink: true, PortalHeader: true, PortalPhotoThumb: true } } })
  await flushPromises()
  expect(view.text()).not.toContain('Obra B')
  showTab()
  await flushPromises()
  expect(view.text()).toContain('Obra B')
  view.unmount()
})

it('Documentos: versão antiga recusada no download recarrega a lista e avisa o cliente', async () => {
  api.listPortalDocuments.mockResolvedValueOnce([doc('anexo-v1', 1)]).mockResolvedValueOnce([doc('anexo-v2', 2)])
  vi.spyOn(portalStorage, 'downloadDocumentPdf').mockRejectedValueOnce(new Error('Anexo indisponível'))
  const view = mount(PortalDocumentsView, withProject(project(10)))
  await flushPromises()
  await view.get('button.portal-btn-secondary').trigger('click')
  await flushPromises()
  expect(api.listPortalDocuments).toHaveBeenCalledTimes(2)
  expect(view.get('[role="alert"]').text()).toContain('mudou desde que a lista foi aberta')
  expect(view.text()).not.toContain('Anexo indisponível')
  view.unmount()
})

it('Resumo: consulta de destaques que falha mostra aviso em vez de sumir', async () => {
  api.listPortalPhotos.mockRejectedValueOnce(new Error('falha DEMONSTRATIVA'))
  api.listPortalUpdates.mockResolvedValueOnce({ items: [], totalCount: 0 })
  const view = mount(PortalProjectSummaryView, withProject(project(10)))
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('as fotos recentes')
  view.unmount()
})

it('Resumo: avanço recarregado pelo layout busca os destaques de novo', async () => {
  api.listPortalPhotos.mockResolvedValue({ items: [], totalCount: 0, hiddenCount: 0 })
  api.listPortalUpdates.mockResolvedValue({ items: [], totalCount: 0 })
  const current = ref(project(10))
  const view = mount(PortalProjectSummaryView, { global: { ...withProject(project(10)).global,
    provide: { [PORTAL_PROJECT_KEY as symbol]: { project: computed(() => current.value), openHiddenWorkHelp: vi.fn(), announce: vi.fn() } } } })
  await flushPromises()
  current.value = project(40)
  await flushPromises()
  expect(api.listPortalPhotos).toHaveBeenCalledTimes(2)
  view.unmount()
})

/** `project` trocável, como o layout faz ao recarregar a obra. */
const reloadable = (first: PortalProjectDetail) => {
  const current = ref(first)
  const options = { global: { ...withProject(first).global,
    provide: { [PORTAL_PROJECT_KEY as symbol]: { project: computed(() => current.value), openHiddenWorkHelp: vi.fn(), announce: vi.fn() } } } }
  return { current, options }
}


it('Documentos: categoria filtrada que some da lista relida volta para "Todos"', async () => {
  const of = (attachment: string, category: string, title: string) => ({ ...doc(attachment, 1), title,
    category: category as PortalDocumentItem['category'] })
  const memorial = of('anexo-a', 'design', 'Memorial DEMONSTRATIVO')
  api.listPortalDocuments.mockResolvedValueOnce([memorial, of('anexo-b', 'legal', 'Alvará DEMONSTRATIVO')])
    .mockResolvedValueOnce([memorial])
  const { current, options } = reloadable(project(10))
  const view = mount(PortalDocumentsView, options)
  await flushPromises()
  await view.findAll('button.portal-chip').find((b) => b.text() === 'Licenças e alvará')!.trigger('click')
  expect(view.text()).not.toContain('Memorial DEMONSTRATIVO')
  current.value = project(40)
  await flushPromises()
  expect(view.text()).toContain('Memorial DEMONSTRATIVO')
  view.unmount()
})
it('Linha do tempo: obra recarregada pelo layout busca as atualizações de novo', async () => {
  api.listPortalUpdates.mockResolvedValue({ items: [], totalCount: 0 })
  const { current, options } = reloadable(project(10))
  const view = mount(PortalTimelineView, options)
  await flushPromises()
  current.value = project(40)
  await flushPromises()
  expect(api.listPortalUpdates).toHaveBeenCalledTimes(2)
  view.unmount()
})

it('Galeria: obra recarregada pelo layout mantém a etapa escolhida', async () => {
  api.listPortalPhotos.mockResolvedValue({ items: [], totalCount: 0, hiddenCount: 0 })
  const ETAPA = '00000000-0000-4000-8000-0000000000e1'
  const withGroup = (progress: number) => ({ ...project(progress), published_snapshot: { nodes: [{ id: ETAPA, parent_id: null,
    kind: 'group', name: 'Fundação DEMONSTRATIVA', position: 1, physical: null }] } }) as unknown as PortalProjectDetail
  const { current, options } = reloadable(withGroup(10))
  const view = mount(PortalGalleryView, options)
  await flushPromises()
  await view.get('select').setValue(ETAPA)
  await flushPromises()
  current.value = withGroup(40)
  await flushPromises()
  expect(api.listPortalPhotos).toHaveBeenCalledTimes(3)
  expect(api.listPortalPhotos.mock.calls.at(-1)![0]).toMatchObject({ groupId: ETAPA })
  expect((view.get('select').element as HTMLSelectElement).value).toBe(ETAPA)
  view.unmount()
})

it('Documentos: aviso de versão nova com outra consulta ao mesmo tempo que falha; a tela fica com a lista lida', async () => {
  let answer!: (list: PortalDocumentItem[]) => void
  api.listPortalDocuments.mockResolvedValueOnce([doc('anexo-v1', 1)])
    .mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
    .mockRejectedValueOnce(new Error('rede DEMONSTRATIVA'))
  vi.spyOn(portalStorage, 'downloadDocumentPdf').mockRejectedValueOnce(new Error('Anexo indisponível'))
  const { current, options } = reloadable(project(10))
  const view = mount(PortalDocumentsView, options)
  await flushPromises()
  await view.get('button.portal-btn-secondary').trigger('click')
  await flushPromises()
  current.value = project(40)
  await flushPromises()
  answer([doc('anexo-v2', 2)])
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('mudou desde que a lista foi aberta')
  expect(view.text()).toContain('v2')
  expect(view.text()).not.toContain('Versão v1')
  view.unmount()
})

// Servidor por offset para as listas paginadas (mais recente primeiro).
const pages = <T>(all: T[], extra: object = {}) => ({ offset = 0, limit = 15 }: { offset?: number; limit?: number }) =>
  Promise.resolve({ items: all.slice(offset, offset + limit), totalCount: all.length, ...extra })

it('Linha do tempo: voltar à aba mantém as atualizações já carregadas', async () => {
  const all = Array.from({ length: 40 }, (_, i) => ({ id: `u${i}`, type: 'progress', title: `Atualização ${i} DEMONSTRATIVA`, body: '',
    published_at: '2026-12-01T12:00:00Z', author_name: null, wbs_node_id: null, wbs_node_name: null }))
  api.listPortalUpdates.mockImplementation(pages(all))
  const { current, options } = reloadable(project(10))
  const view = mount(PortalTimelineView, options)
  await flushPromises()
  await view.findAll('button').find((b) => b.text().startsWith('Carregar mais'))!.trigger('click')
  await flushPromises()
  expect(view.findAll('article')).toHaveLength(30)
  api.listPortalUpdates.mockClear()
  current.value = project(40)
  await flushPromises()
  expect(api.listPortalUpdates.mock.calls.map(([input]) => input.offset)).toEqual([0, 15])
  expect(view.findAll('article')).toHaveLength(30)
  view.unmount()
})

it('Galeria: voltar à aba mantém as fotos já carregadas', async () => {
  const all = Array.from({ length: 60 }, (_, i) => ({ attachment_id: `f${i}`, wbs_node_id: null, service_name: 'Serviço DEMONSTRATIVO',
    group_id: null, group_name: null, captured_at: null, uploaded_at: '2026-12-01T12:00:00Z', description: null,
    location_text: null, is_hidden_work: false, width: 10, height: 10 }))
  api.listPortalPhotos.mockImplementation(pages(all, { hiddenCount: 0 }))
  const { current, options } = reloadable(project(10))
  const view = mount(PortalGalleryView, options)
  await flushPromises()
  await view.findAll('button').find((b) => b.text().startsWith('Carregar mais'))!.trigger('click')
  await flushPromises()
  api.listPortalPhotos.mockClear()
  current.value = project(40)
  await flushPromises()
  expect(api.listPortalPhotos.mock.calls.map(([input]) => input.offset)).toEqual([0, 24])
  expect(view.findAll('button').find((b) => b.text().startsWith('Carregar mais'))).toBeTruthy()
  view.unmount()
})

it('Galeria: "Carregar mais" que falha mantém as fotos e repete do mesmo ponto', async () => {
  const all = Array.from({ length: 30 }, (_, i) => ({ attachment_id: `f${i}`, wbs_node_id: null, service_name: 'Serviço DEMONSTRATIVO',
    group_id: null, group_name: null, captured_at: null, uploaded_at: '2026-12-01T12:00:00Z', description: null,
    location_text: null, is_hidden_work: false, width: 10, height: 10 }))
  const read = pages(all, { hiddenCount: 0 })
  let failNext = false
  api.listPortalPhotos.mockImplementation(async (input: { offset: number }) => {
    if (failNext) { failNext = false; throw new TypeError('Failed to fetch') }
    return read(input)
  })
  const view = mount(PortalGalleryView, withProject(project(10)))
  await flushPromises()
  const shown = () => view.findAll('.portal-photo-grid > button').length
  const before = shown()
  failNext = true
  await view.findAll('button').find((b) => b.text().startsWith('Carregar mais'))!.trigger('click')
  await flushPromises()
  expect(view.get('[role="alert"]').text()).toContain('Não foi possível carregar mais fotos')
  expect(shown()).toBe(before)
  api.listPortalPhotos.mockClear()
  await view.findAll('button').find((b) => b.text().startsWith('Carregar mais'))!.trigger('click')
  await flushPromises()
  expect(api.listPortalPhotos.mock.calls.map(([input]) => input.offset)).toEqual([before])
  expect(shown()).toBe(30)
  expect(view.find('[role="alert"]').exists()).toBe(false)
  view.unmount()
})

it('Galeria: etapa que some do seletor volta para todas e avisa', async () => {
  const ETAPA = '00000000-0000-4000-8000-0000000000e2'
  const photo = { attachment_id: 'f1', wbs_node_id: null, service_name: 'Serviço DEMONSTRATIVO', group_id: ETAPA,
    group_name: 'Etapa DEMONSTRATIVA', captured_at: null, uploaded_at: '2026-12-01T12:00:00Z', description: null,
    location_text: null, is_hidden_work: false, width: 10, height: 10 }
  // Primeiro a foto da etapa aparece (a etapa entra no seletor); depois, filtrada, a etapa não tem mais foto.
  api.listPortalPhotos.mockResolvedValueOnce({ items: [photo], totalCount: 1, hiddenCount: 0 })
    .mockResolvedValue({ items: [], totalCount: 0, hiddenCount: 0 })
  const view = mount(PortalGalleryView, withProject(project(10)))
  await flushPromises()
  await view.get('select').setValue(ETAPA)
  await flushPromises()
  expect(api.listPortalPhotos.mock.calls.at(-1)![0]).toMatchObject({ groupId: null })
  expect((view.get('select').element as HTMLSelectElement).value).toBe('all')
  expect(view.text()).toContain('A etapa escolhida não tem mais fotos publicadas')
  view.unmount()
})

it('Galeria: "Serviços ocultos" numa etapa que só aparece pelas fotos mantém a etapa no seletor, sem aviso', async () => {
  const ETAPA = '00000000-0000-4000-8000-0000000000e4'
  const photo = { attachment_id: 'f1', wbs_node_id: null, service_name: 'Serviço DEMONSTRATIVO', group_id: ETAPA,
    group_name: 'Etapa DEMONSTRATIVA', captured_at: null, uploaded_at: '2026-12-01T12:00:00Z', description: null,
    location_text: null, is_hidden_work: false, width: 10, height: 10 }
  // A etapa não está na publicação da EAP; só tem fotos comuns, nenhuma de serviço oculto.
  api.listPortalPhotos.mockImplementation(async ({ hiddenOnly }: { hiddenOnly: boolean }) =>
    (hiddenOnly ? { items: [], totalCount: 0, hiddenCount: 0 } : { items: [photo], totalCount: 1, hiddenCount: 0 }))
  const view = mount(PortalGalleryView, withProject(project(10)))
  await flushPromises()
  await view.get('select').setValue(ETAPA)
  await flushPromises()
  const chip = view.findAll('button').find((b) => b.text().startsWith('Serviços ocultos'))!
  await chip.trigger('click')
  await flushPromises()
  expect(api.listPortalPhotos.mock.calls.at(-1)![0]).toMatchObject({ hiddenOnly: true, groupId: ETAPA })
  expect(view.text()).not.toContain('A etapa escolhida não tem mais fotos publicadas')
  expect((view.get('select').element as HTMLSelectElement).value).toBe(ETAPA)
  expect(view.find(`option[value="${ETAPA}"]`).exists()).toBe(true)
  expect(view.text()).toContain('Nenhuma foto encontrada com os filtros selecionados.')
  // Saída: desligar o filtro volta às fotos da etapa.
  await chip.trigger('click')
  await flushPromises()
  expect(view.text()).not.toContain('Nenhuma foto encontrada')
  expect((view.get('select').element as HTMLSelectElement).value).toBe(ETAPA)
  view.unmount()
})

it('Galeria: aviso da etapa que sumiu fica até trocar de obra', async () => {
  const ETAPA = '00000000-0000-4000-8000-0000000000e3'
  const photo = { attachment_id: 'f1', wbs_node_id: null, service_name: 'Serviço DEMONSTRATIVO', group_id: ETAPA,
    group_name: 'Etapa DEMONSTRATIVA', captured_at: null, uploaded_at: '2026-12-01T12:00:00Z', description: null,
    location_text: null, is_hidden_work: false, width: 10, height: 10 }
  api.listPortalPhotos.mockResolvedValueOnce({ items: [photo], totalCount: 1, hiddenCount: 0 })
    .mockResolvedValue({ items: [], totalCount: 0, hiddenCount: 0 })
  const { current, options } = reloadable(project(10))
  const view = mount(PortalGalleryView, options)
  await flushPromises()
  await view.get('select').setValue(ETAPA)
  await flushPromises()
  expect(view.text()).toContain('A etapa escolhida não tem mais fotos publicadas')
  current.value = project(40)
  await flushPromises()
  expect(view.text()).toContain('A etapa escolhida não tem mais fotos publicadas')
  current.value = { ...project(10), project_id: '00000000-0000-4000-8000-000000000002' } as PortalProjectDetail
  await flushPromises()
  expect(view.text()).not.toContain('A etapa escolhida não tem mais fotos publicadas')
  view.unmount()
})

it('Documentos: a lista lida depois da falha não substitui uma consulta mais nova que deu certo', async () => {
  let local!: (list: PortalDocumentItem[]) => void
  let newer!: (list: PortalDocumentItem[]) => void
  api.listPortalDocuments.mockResolvedValueOnce([doc('anexo-v1', 1)])
    .mockImplementationOnce(() => new Promise((resolve) => { local = resolve }))
    .mockImplementationOnce(() => new Promise((resolve) => { newer = resolve }))
  vi.spyOn(portalStorage, 'downloadDocumentPdf').mockRejectedValueOnce(new Error('Anexo indisponível'))
  const { current, options } = reloadable(project(10))
  const view = mount(PortalDocumentsView, options)
  await flushPromises()
  await view.get('button.portal-btn-secondary').trigger('click')
  await flushPromises()
  current.value = project(40)
  await flushPromises()
  newer([doc('anexo-v3', 3)])
  await flushPromises()
  local([doc('anexo-v2', 2)])
  await flushPromises()
  expect(view.text()).toContain('v3')
  expect(view.text()).not.toContain('v2')
  view.unmount()
})
