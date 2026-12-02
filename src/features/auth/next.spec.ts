import { beforeEach, describe, expect, it } from 'vitest'
import { consumeNext, safeNext, saveNext } from './next'

describe('safeNext', () => {
  it('aceita caminho interno', () => expect(safeNext('/convite/abc')).toBe('/convite/abc'))
  it('rejeita host externo e protocolo', () => {
    expect(safeNext('//evil.example')).toBe('/')
    expect(safeNext('/\\evil.example')).toBe('/')
    expect(safeNext('https://evil.example')).toBe('/')
    expect(safeNext(undefined)).toBe('/')
  })
})

describe('saveNext / consumeNext', () => {
  beforeEach(() => localStorage.clear())
  it('devolve o destino uma única vez', () => {
    saveNext('/convite/abc')
    expect(consumeNext()).toBe('/convite/abc')
    expect(consumeNext()).toBe('/')
  })
  it('expira após 1 hora', () => {
    saveNext('/convite/abc', localStorage, 0)
    expect(consumeNext(localStorage, 60 * 60 * 1000 + 1)).toBe('/')
  })
  it('ignora conteúdo corrompido', () => {
    localStorage.setItem('obra360.postLoginNext', '{x')
    expect(consumeNext()).toBe('/')
  })
})
