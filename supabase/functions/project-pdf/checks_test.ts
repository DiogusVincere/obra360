// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { pdfLooksComplete, requestIdOf, sameUpload, uploadRequest, type UploadRequest } from './checks.ts'

const bytes = (text: string) => new TextEncoder().encode(text).buffer

describe('envio de PDF', () => {
  it('PDF sem %%EOF no fim é incompleto; depois do último, só espaço ou NUL', () => {
    expect(pdfLooksComplete(bytes('%PDF-1.7\nDEMONSTRATIVO\n%%EOF\n'))).toBe(true)
    expect(pdfLooksComplete(bytes(`%PDF-1.7\n%%EOF${' '.repeat(500)}\0\0`))).toBe(true)
    expect(pdfLooksComplete(bytes('%PDF-1.7\nDEMONSTRATIVO cortado'))).toBe(false)
    expect(pdfLooksComplete(bytes(`%PDF-1.7\n%%EOF\n${'x'.repeat(2000)}`))).toBe(false)
    // Revisão incremental (ex.: assinatura) cortada depois do %%EOF anterior.
    expect(pdfLooksComplete(bytes('%PDF-1.7\n%%EOF\n1 0 obj\n<< /Type /Sig /Contents <0A1B'))).toBe(false)
    expect(pdfLooksComplete(bytes('%PDF-1.7\n%%EOF\n1 0 obj\n<< /Type /Sig >>\nendobj\n%%EOF\n'))).toBe(true)
  })

  const versions = [
    { id: 'v1', document_id: 'doc-a', notes: null,
      documents: { title: 'Projeto DEMONSTRATIVO', category: 'project', visible_to_client: false, published_version_id: null } },
    { id: 'v2', document_id: 'doc-b', notes: 'obs',
      documents: [{ title: 'Outro DEMONSTRATIVO', category: 'contract', visible_to_client: true, published_version_id: 'v2' }] },
  ]
  const ask = (over: Partial<UploadRequest>): UploadRequest =>
    ({ documentId: '', title: '', category: '', notes: '', visible: false, requireInternal: false, ...over })

  it('reenvio igual: acha a versão do mesmo documento (id em maiúsculas também) ou do documento novo igual', () => {
    expect(sameUpload(versions, ask({ documentId: 'DOC-A' }))?.id).toBe('v1')
    expect(sameUpload(versions, ask({ documentId: 'doc-b', notes: 'obs', visible: true }))?.id).toBe('v2')
    expect(sameUpload(versions, ask({ title: 'Projeto DEMONSTRATIVO', category: 'project' }))?.id).toBe('v1')
    expect(sameUpload(null, ask({ documentId: 'doc-a' }))).toBeNull()
  })

  it('qualquer mudança no pedido grava de novo: título, categoria, observações ou publicação', () => {
    expect(sameUpload(versions, ask({ title: 'Título novo', category: 'project' }))).toBeNull()
    expect(sameUpload(versions, ask({ title: 'Projeto DEMONSTRATIVO', category: 'contract' }))).toBeNull()
    expect(sameUpload(versions, ask({ documentId: 'doc-a', notes: 'nova' }))).toBeNull()
    expect(sameUpload(versions, ask({ documentId: 'doc-a', visible: true }))).toBeNull()
    expect(sameUpload(versions, ask({ documentId: 'doc-b', notes: 'obs' }))).toBeNull()
  })

  it('PDF que precisa ser interno nunca reaproveita documento publicado nem arquivado', () => {
    expect(sameUpload(versions, ask({ documentId: 'doc-b', notes: 'obs', visible: true, requireInternal: true }))).toBeNull()
    expect(sameUpload(versions, ask({ documentId: 'doc-a', requireInternal: true }))?.id).toBe('v1')
    const archived = [{ ...versions[0]!, documents: { ...versions[0]!.documents, archived_at: '2026-12-20T00:00:00Z' } }]
    expect(sameUpload(archived, ask({ documentId: 'doc-a' }))).toBeNull()
  })
})

it('formulário do envio → pedido comparado no reenvio: publicação e PDF interno vêm do texto "true"', () => {
  const form = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null })
  const fields = { documentId: '', title: 'ART 111', category: 'technical_responsibility', notes: '' }
  expect(uploadRequest(form({ visible: 'true', requireInternal: 'true' }), fields))
    .toEqual({ ...fields, visible: true, requireInternal: true })
  expect(uploadRequest(form({ visible: 'false' }), fields)).toMatchObject({ visible: false, requireInternal: false })
  expect(uploadRequest(null, fields)).toMatchObject({ visible: false, requireInternal: false })
  // Pedido interno não reaproveita documento publicado: a ligação com sameUpload passa a flag adiante.
  const published = [{ id: 'v1', document_id: 'd1', notes: '', documents: { title: 'ART 111', category: 'technical_responsibility',
    visible_to_client: true, published_version_id: 'v1', archived_at: null } }]
  expect(sameUpload(published, uploadRequest(form({ visible: 'true', requireInternal: 'true' }), fields))).toBeNull()
  expect(sameUpload(published, uploadRequest(form({ visible: 'true' }), fields))?.id).toBe('v1')
})

it('id do pedido: vazio é cliente antigo, inválido é recusado, uuid passa em minúsculas', () => {
  const form = (value?: string) => ({ get: () => value ?? null })
  expect(requestIdOf(null)).toBe('')
  expect(requestIdOf(form())).toBe('')
  expect(requestIdOf(form('nao-e-uuid'))).toBeNull()
  expect(requestIdOf(form('0190A1B2-C3D4-7E5F-8A9B-0C1D2E3F4A5B'))).toBe('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b')
})
