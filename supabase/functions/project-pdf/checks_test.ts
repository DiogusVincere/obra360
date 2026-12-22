// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { pdfLooksComplete, sameUpload } from './checks.ts'

const bytes = (text: string) => new TextEncoder().encode(text).buffer

describe('envio de PDF', () => {
  it('PDF sem %%EOF no fim é incompleto; com espaço ou lixo curto depois, passa', () => {
    expect(pdfLooksComplete(bytes('%PDF-1.7\nDEMONSTRATIVO\n%%EOF\n'))).toBe(true)
    expect(pdfLooksComplete(bytes(`%PDF-1.7\n%%EOF${' '.repeat(500)}`))).toBe(true)
    expect(pdfLooksComplete(bytes('%PDF-1.7\nDEMONSTRATIVO cortado'))).toBe(false)
    expect(pdfLooksComplete(bytes(`%PDF-1.7\n%%EOF\n${'x'.repeat(2000)}`))).toBe(false)
  })

  it('reenvio: acha a versão do mesmo documento (id em maiúsculas também) ou do documento novo com o mesmo título', () => {
    const versions = [
      { id: 'v1', document_id: 'doc-a', documents: { title: 'Projeto DEMONSTRATIVO' } },
      { id: 'v2', document_id: 'doc-b', documents: [{ title: 'Outro DEMONSTRATIVO' }] },
    ]
    expect(sameUpload(versions, 'DOC-A', '')?.id).toBe('v1')
    expect(sameUpload(versions, 'doc-b', '')?.id).toBe('v2')
    expect(sameUpload(versions, '', 'Outro DEMONSTRATIVO')?.id).toBe('v2')
    expect(sameUpload(versions, '', 'Título novo')).toBeNull()
    expect(sameUpload(versions, 'doc-c', '')).toBeNull()
    expect(sameUpload(null, 'doc-a', '')).toBeNull()
  })
})
