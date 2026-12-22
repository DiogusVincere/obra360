// @vitest-environment node
import { expect, it } from 'vitest'
import { partLimitBytes, uploadSizeFailure, UserFacingError } from './limits.ts'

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
