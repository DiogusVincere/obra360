import { beforeEach, expect, it, vi } from 'vitest'

const invoke = vi.fn()
vi.mock('@/services/supabase', () => ({ supabase: { functions: { invoke } } }))
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))

const { clearPortalMediaCache, portalStorage, prefetchPortalCovers } = await import('./storage')
const signed = (id: string) => `/storage/v1/object/sign/org-files/org/o/project/p/${id}/thumb?token=DEMONSTRATIVO`

beforeEach(() => {
  invoke.mockReset()
  clearPortalMediaCache()
})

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
  const pending = portalStorage.getPhotoSignedUrl('capa', 'thumb')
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
