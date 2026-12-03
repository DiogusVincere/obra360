import { describe, expect, it } from 'vitest'
import { backoffMs, classifyFailure } from './errors'

describe('classifyFailure', () => {
  it('sem rede é sempre falha de rede', () => {
    expect(classifyFailure({ code: '23514', message: 'x' }, false)).toBe('network')
  })
  it('falha de fetch do PostgREST (code vazio, status 0) é rede', () => {
    expect(classifyFailure({ code: '', message: 'TypeError: Failed to fetch' }, true)).toBe('network')
    expect(classifyFailure({ name: 'AuthRetryableFetchError', status: 0, message: 'x' }, true)).toBe('network')
  })
  it('JWT expirado pede novo login', () => {
    expect(classifyFailure({ code: 'PGRST303', message: 'JWT expired' }, true)).toBe('session')
    expect(classifyFailure({ name: 'AuthSessionMissingError', message: 'Auth session missing!' }, true)).toBe('session')
  })
  it('erro de regra do banco é recusa definitiva', () => {
    expect(classifyFailure({ code: '23514', message: 'Transição inválida' }, true)).toBe('rejected')
    expect(classifyFailure({ code: '42501', message: 'Sem permissão' }, true)).toBe('rejected')
  })
  it('falha passageira do banco é tratada como rede', () => {
    expect(classifyFailure({ code: '40001', message: 'serialization' }, true)).toBe('network')
    expect(classifyFailure({ code: '57P01', message: 'shutdown' }, true)).toBe('network')
  })
})

describe('backoffMs', () => {
  it('dobra a cada tentativa e para em 5 minutos', () => {
    expect(backoffMs(1)).toBe(2000)
    expect(backoffMs(3)).toBe(8000)
    expect(backoffMs(30)).toBe(300_000)
  })
})
