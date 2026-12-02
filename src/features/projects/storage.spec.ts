// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { documentStorage } from './storage'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@/services/supabase', () => ({ supabase: { functions: { invoke } } }))
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))

const upload = { orgId: 'org-id', projectId: 'project-id', documentId: 'document-id', notes: '' }

describe('documentStorage', () => {
  beforeEach(() => invoke.mockReset())

  it('rejeita arquivos acima de 15 MiB antes de enviar', async () => {
    const file = new File([new Uint8Array(15 * 1024 * 1024 + 1)], 'demonstrativo.pdf')
    await expect(documentStorage.put({ ...upload, file })).rejects.toThrow('O PDF deve ter até 15 MB.')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('calcula o SHA-256 antes de enviar o PDF com os identificadores da obra', async () => {
    invoke.mockResolvedValue({ data: { versionId: 'version-id' } })
    const file = new File(['%PDF-1.4\n% DEMONSTRATIVO'], 'demonstrativo.pdf', { type: 'application/pdf' })
    await expect(documentStorage.put({ ...upload, file })).resolves.toBe('version-id')
    const [name, request] = invoke.mock.calls[0]!
    expect(name).toBe('project-pdf')
    expect(request.headers).toEqual({ 'X-Org-Id': 'org-id', 'X-Project-Id': 'project-id' })
    expect(request.body.get('file')).toBe(file)
    expect(request.body.get('sha256')).toBe('d98f424f9666aff5fe9f53255b77968ad30c7b082c574ed0f2603bce633273d0')
  })

  it('usa a origem pública do Supabase para o download assinado', async () => {
    invoke.mockResolvedValue({ data: { path: '/storage/v1/object/sign/org-files/teste/display?token=teste' } })
    await expect(documentStorage.getSignedUrl('attachment-id'))
      .resolves.toBe('http://127.0.0.1:54321/storage/v1/object/sign/org-files/teste/display?token=teste')
  })

  it.each([
    '//kong:8000/arquivo.pdf',
    '/storage/v1/object/sign/outro-bucket/arquivo.pdf',
    '/storage/v1/object/sign/org-files/%2e%2e/outro-bucket/arquivo.pdf',
  ])('rejeita caminho fora do bucket do módulo: %s', async (path) => {
    invoke.mockResolvedValue({ data: { path } })
    await expect(documentStorage.getSignedUrl('attachment-id')).rejects.toThrow('Link do PDF inválido.')
  })
})
