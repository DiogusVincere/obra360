import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const invoke = vi.fn()
vi.mock('@/services/supabase', () => ({ supabase: { functions: { invoke } } }))
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))

const { clearPortalMediaCache, COVER_LIST, portalStorage, prefetchPortalCovers } = await import('./storage')
const signed = (id: string) => `/storage/v1/object/sign/org-files/org/o/project/p/${id}/thumb?token=DEMONSTRATIVO`

beforeEach(() => {
  invoke.mockReset()
  clearPortalMediaCache()
})
afterEach(() => { vi.useRealTimers() })

it('pede as capas em paralelo e a miniatura usa a URL assinada sem nova chamada', async () => {
  invoke.mockResolvedValueOnce({ data: { covers: [{ attachmentId: 'capa', path: signed('capa') }] }, error: null })
  await prefetchPortalCovers('00000000-0000-7000-8000-000000000001')
  expect(invoke).toHaveBeenCalledWith('project-photo',
    { body: { covers: true, projectId: '00000000-0000-7000-8000-000000000001' } })

  const url = await portalStorage.getPhotoSignedUrl('capa', 'thumb')
  expect(url).toBe(`http://127.0.0.1:54321${signed('capa')}`)
  expect(invoke).toHaveBeenCalledTimes(1)
})

it('miniatura pedida antes de as capas chegarem espera por elas em vez de chamar de novo', async () => {
  let answer!: (value: unknown) => void
  invoke.mockReturnValueOnce(new Promise((resolve) => { answer = resolve }))
  void prefetchPortalCovers()
  const pending = portalStorage.getPhotoSignedUrl('capa', 'thumb', { coverScope: COVER_LIST })
  answer({ data: { covers: [{ attachmentId: 'capa', path: signed('capa') }] }, error: null })
  expect(await pending).toBe(`http://127.0.0.1:54321${signed('capa')}`)
  expect(invoke).toHaveBeenCalledTimes(1)
})

it('falha ou caminho fora do bucket nas capas cai no pedido normal da miniatura', async () => {
  invoke.mockResolvedValueOnce({ data: { covers: [{ attachmentId: 'capa', path: 'https://outro.site/x.jpg' }] }, error: null })
  await prefetchPortalCovers()
  invoke.mockResolvedValueOnce({ data: { path: signed('capa') }, error: null })
  expect(await portalStorage.getPhotoSignedUrl('capa', 'thumb')).toBe(`http://127.0.0.1:54321${signed('capa')}`)
  expect(invoke).toHaveBeenLastCalledWith('project-photo', { body: { attachmentId: 'capa', variant: 'thumb', download: false } })

  invoke.mockRejectedValueOnce(new Error('Failed to fetch'))
  await expect(prefetchPortalCovers()).resolves.toBeUndefined()
})

const covers = (...ids: string[]) => ({ data: { covers: ids.map((id) => ({ attachmentId: id, path: signed(id) })) }, error: null })
const single = (id: string) => ({ data: { path: signed(id) }, error: null })
const OBRA = '00000000-0000-7000-8000-000000000001'

it('miniatura de galeria ou de outra obra não espera as capas em andamento', async () => {
  invoke.mockReturnValueOnce(new Promise(() => undefined)).mockResolvedValueOnce(single('galeria')).mockResolvedValueOnce(single('outra'))
  void prefetchPortalCovers()
  expect(await portalStorage.getPhotoSignedUrl('galeria', 'thumb')).toContain('/galeria/')
  expect(await portalStorage.getPhotoSignedUrl('outra', 'thumb', { coverScope: OBRA })).toContain('/outra/')
})

it('lista carregada há pouco dispensa o pedido da obra e o da volta; depois de vencer, pede de novo e a capa espera', async () => {
  vi.useFakeTimers()
  invoke.mockResolvedValueOnce(covers('capa'))
  await prefetchPortalCovers()
  await prefetchPortalCovers(OBRA)
  await prefetchPortalCovers()
  expect(invoke).toHaveBeenCalledTimes(1)

  vi.advanceTimersByTime(4 * 60_000)
  invoke.mockResolvedValueOnce(covers('capa'))
  void prefetchPortalCovers(OBRA)
  await portalStorage.getPhotoSignedUrl('capa', 'thumb', { coverScope: OBRA })
  expect(invoke).toHaveBeenCalledTimes(2)
})

it('falha do pedido antecipado não impede uma nova tentativa', async () => {
  invoke.mockResolvedValueOnce({ data: null, error: new Error('502') }).mockResolvedValueOnce(covers('capa'))
  await prefetchPortalCovers()
  await prefetchPortalCovers()
  expect(invoke).toHaveBeenCalledTimes(2)
})

it('resposta que chega depois de Sair não regrava a URL da sessão anterior', async () => {
  let answerCovers!: (value: unknown) => void
  let answerThumb!: (value: unknown) => void
  invoke.mockReturnValueOnce(new Promise((resolve) => { answerCovers = resolve }))
    .mockReturnValueOnce(new Promise((resolve) => { answerThumb = resolve }))
  const prefetch = prefetchPortalCovers()
  const thumb = portalStorage.getPhotoSignedUrl('foto', 'thumb')
  clearPortalMediaCache()
  answerCovers(covers('capa'))
  answerThumb(single('foto'))
  await Promise.all([prefetch, thumb])

  invoke.mockResolvedValueOnce(single('capa')).mockResolvedValueOnce(single('foto'))
  await portalStorage.getPhotoSignedUrl('capa', 'thumb', { coverScope: COVER_LIST })
  await portalStorage.getPhotoSignedUrl('foto', 'thumb')
  expect(invoke).toHaveBeenCalledTimes(4)
})
