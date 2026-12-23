// @vitest-environment node
import { expect, it } from 'vitest'
import { cutInstant, lateRow, partLimitBytes, uploadSizeFailure, UserFacingError } from './limits.ts'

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

it('anexo concluído depois do início sai da parte de dados; antes, pendente ou sem data, fica', () => {
  const start = cutInstant('2026-12-22 10:00:00.5+00')
  const none = new Set<string>()
  expect(lateRow('attachments', { uploaded_at: '2026-12-22T10:00:01.000+00:00' }, start, none)).toBe(true)
  expect(lateRow('attachments', { uploaded_at: '2026-12-22T09:59:59.000+00:00' }, start, none)).toBe(false)
  expect(lateRow('attachments', { uploaded_at: null }, start, none)).toBe(false)
  expect(lateRow('projects', { uploaded_at: '2026-12-22T10:00:01.000+00:00' }, start, none)).toBe(false)
})

it('relatório com PDF fora da lista de arquivos (finalizado depois do início) sai; sem PDF ou na lista, fica', () => {
  const start = cutInstant('2026-12-22T10:00:00Z')
  const listed = new Set(['r1'])
  expect(lateRow('report_snapshots', { id: 'r1', pdf_sha256: 'a' }, start, listed)).toBe(false)
  expect(lateRow('report_snapshots', { id: 'r2', pdf_sha256: 'a' }, start, listed)).toBe(true)
  expect(lateRow('report_snapshots', { id: 'r3', pdf_sha256: null }, start, listed)).toBe(false)
})

it('início nulo ou inválido para a exportação em vez de deixar passar tudo', () => {
  expect(() => cutInstant(null)).toThrow('Exportação sem início de processamento')
  expect(() => cutInstant('não é data')).toThrow('Exportação sem início de processamento')
})
