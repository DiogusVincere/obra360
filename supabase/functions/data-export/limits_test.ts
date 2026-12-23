// @vitest-environment node
import { expect, it } from 'vitest'
import { cutInstant, cutPage, partLimitBytes, reportCut, uploadSizeFailure, UserFacingError } from './limits.ts'

const MB = 1024 * 1024

it.each([[undefined, 90], ['', 90], ['50', 50], [' 50 ', 50], ['0', 90], ['91', 90], ['abc', 90], ['12.5', 90]])(
  'limite da parte de dados (%j) = %i MB', (raw, mb) => {
    expect(partLimitBytes(raw as string | undefined)).toBe(mb * MB)
  })

it('recusa por tamanho do armazenamento vira mensagem clara; outras falhas não', () => {
  expect(uploadSizeFailure({ message: 'The object exceeded the maximum allowed size', statusCode: '413' })).toBeInstanceOf(UserFacingError)
  expect(uploadSizeFailure({ status: 413 })).toBeInstanceOf(UserFacingError)
  expect(uploadSizeFailure({ message: 'Payload too large' })?.message).toContain('limita cada arquivo')
  expect(uploadSizeFailure({ message: 'Invalid JWT', statusCode: '401' })).toBeNull()
  expect(uploadSizeFailure(null)).toBeNull()
})

const start = cutInstant('2026-12-22 10:00:00.5+00')
const keptIds = (table: string, page: Record<string, unknown>[], ids: ReadonlySet<string> = new Set()) =>
  cutPage(table, page, start, ids).kept.map((row) => row.id)

it('anexo concluído depois do início sai da parte de dados; antes, pendente ou sem data, fica', () => {
  const page = [{ id: 'depois', uploaded_at: '2026-12-22T10:00:01.000+00:00' }, { id: 'antes', uploaded_at: '2026-12-22T09:59:59.000+00:00' },
    { id: 'pendente', uploaded_at: null }]
  expect(keptIds('attachments', page)).toEqual(['antes', 'pendente'])
  expect(cutPage('attachments', page, start, new Set()).late).toBe(1)
  expect(keptIds('projects', [{ id: 'p', uploaded_at: '2026-12-22T10:00:01.000+00:00' }])).toEqual(['p'])
})

it('lista de arquivos → corte dos relatórios: finalizado depois sai, sem PDF no Storage fica e é listado à parte', () => {
  const { packed, reportIds, missingPdf } = reportCut([
    { attachment_id: 'foto', variant: 'display' }, { attachment_id: 'r1', variant: 'report' },
    { attachment_id: 'r-sem-pdf', variant: 'report_missing' },
  ])
  expect(packed.map((f) => f.attachment_id)).toEqual(['foto', 'r1'])
  expect(missingPdf).toEqual(['r-sem-pdf'])
  const page = [{ id: 'r1', pdf_sha256: 'a' }, { id: 'r-sem-pdf', pdf_sha256: 'a' }, { id: 'r-depois', pdf_sha256: 'a' },
    { id: 'r-rascunho', pdf_sha256: null }]
  expect(keptIds('report_snapshots', page, reportIds)).toEqual(['r1', 'r-sem-pdf', 'r-rascunho'])
  // Sem a lista (reportIds vazio), todo relatório com PDF sairia: o teste prova que a lista chega ao corte.
  expect(keptIds('report_snapshots', page)).toEqual(['r-rascunho'])
})

it('início nulo ou inválido para a exportação em vez de deixar passar tudo', () => {
  expect(() => cutInstant(null)).toThrow('Exportação sem início de processamento')
  expect(() => cutInstant('não é data')).toThrow('Exportação sem início de processamento')
})
