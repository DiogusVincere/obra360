import { beforeEach, describe, expect, it } from 'vitest'
import { bindNextEmail, consumeNext } from './next'
import { loginRedirect } from './loginRedirect'

beforeEach(() => sessionStorage.clear())

describe('loginRedirect (guard do router)', () => {
  it('manda a /entrar sem query e guarda só o caminho, sem token', () => {
    expect(loginRedirect('/org/1/obras/2/eap')).toEqual({ path: '/entrar' })
    bindNextEmail('a@x.com')
    expect(consumeNext('a@x.com')).toBe('/org/1/obras/2/eap')
  })

  it('query com token nunca vai à URL nem ao armazenamento', () => {
    const to = loginRedirect('/org/1/obras/2/eap?aba=x&token=segredo#h')
    expect(to).toEqual({ path: '/entrar' })
    expect(JSON.stringify(sessionStorage)).not.toContain('segredo')
    bindNextEmail('a@x.com')
    expect(consumeNext('a@x.com')).toBe('/org/1/obras/2/eap')
  })

  it('convite e /auth não viram destino', () => {
    loginRedirect('/convite/TOKEN')
    loginRedirect('/auth/callback')
    expect(consumeNext('a@x.com')).toBe('/')
  })
})
