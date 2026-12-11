import { describe, expect, it } from 'vitest'
const AUTH_STORAGE_KEY = 'sb-test-auth-token'
import { callbackFailed, capturePreExchange, maskEmail } from './callbackFailure'

const store = (user?: string) => {
  const s = new Map<string, string>()
  if (user) s.set(AUTH_STORAGE_KEY, JSON.stringify({ user: { id: user } }))
  return { getItem: (k: string) => s.get(k) ?? null } as unknown as Storage
}

describe('capturePreExchange', () => {
  it('lê código, erro e usuário anterior', () => {
    expect(capturePreExchange(AUTH_STORAGE_KEY, '?code=abc', '', store('a'))).toEqual({ hadCode: true, hadError: false, preUserId: 'a' })
    expect(capturePreExchange(AUTH_STORAGE_KEY, '?error=access_denied', '', store())).toMatchObject({ hadError: true, preUserId: null })
    expect(capturePreExchange(AUTH_STORAGE_KEY, '', '#error_code=otp_expired', store())).toMatchObject({ hadError: true })
  })
  it('armazenamento ilegível não lança', () => {
    const broken = { getItem: () => '{x' } as unknown as Storage
    expect(capturePreExchange(AUTH_STORAGE_KEY, '', '', broken).preUserId).toBeNull()
  })
})

describe('callbackFailed', () => {
  const pre = (o: object) => ({ hadCode: false, hadError: false, preUserId: null, ...o })
  it('erro na URL é falha', () => expect(callbackFailed(pre({ hadError: true }), null)).toBe(true))
  it('código trocado: a sessão agora é de outra pessoa = sucesso', () => expect(callbackFailed(pre({ hadCode: true, preUserId: 'a' }), 'b')).toBe(false))
  it('código e a sessão continua a de antes = a troca falhou', () => expect(callbackFailed(pre({ hadCode: true, preUserId: 'a' }), 'a')).toBe(true))
  it('primeiro login (sem sessão antes) com código nunca é falha aqui', () => expect(callbackFailed(pre({ hadCode: true }), 'b')).toBe(false))
})

describe('maskEmail', () => {
  it('mascara o nome', () => expect(maskEmail('paulo@exemplo.com')).toBe('p***@exemplo.com'))
  it('sem e-mail válido', () => expect(maskEmail(undefined)).toBe('outra conta'))
})
