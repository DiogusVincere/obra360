import { describe, expect, it } from 'vitest'
import { callbackFailed, maskEmail } from './callbackFailure'

describe('callbackFailed', () => {
  it('erro na query, code não trocado ou erro no fragmento', () => {
    expect(callbackFailed({ error: 'access_denied' }, '')).toBe(true)
    expect(callbackFailed({ code: 'abc' }, '')).toBe(true)
    expect(callbackFailed({}, '#error=access_denied&error_code=otp_expired')).toBe(true)
  })
  it('retorno limpo não é falha', () => {
    expect(callbackFailed({}, '')).toBe(false)
    expect(callbackFailed({}, '#algo=1')).toBe(false)
  })
})

describe('maskEmail', () => {
  it('mascara o nome', () => expect(maskEmail('paulo@exemplo.com')).toBe('p***@exemplo.com'))
  it('sem e-mail válido', () => expect(maskEmail(undefined)).toBe('outra conta'))
})
