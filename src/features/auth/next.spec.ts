import { beforeEach, describe, expect, it } from 'vitest'
import { clearNext, consumeNext, NEXT_TTL_MS, safeNext, saveNext } from './next'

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
  beforeEach(() => { localStorage.clear(); sessionStorage.clear() })
  it('devolve o destino uma única vez', () => {
    saveNext('/convite/abc')
    expect(consumeNext()).toBe('/convite/abc')
    expect(consumeNext()).toBe('/')
  })
  it('expira após 15 minutos', () => {
    saveNext('/convite/abc', sessionStorage, 0)
    expect(consumeNext(sessionStorage, NEXT_TTL_MS + 1)).toBe('/')
    saveNext('/convite/abc', sessionStorage, 0)
    expect(consumeNext(sessionStorage, NEXT_TTL_MS - 1)).toBe('/convite/abc')
  })
  it('fica só na aba (sessionStorage): não vai para o localStorage compartilhado com outras contas', () => {
    saveNext('/convite/segredo')
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.getItem('obra360.postLoginNext')).toContain('/convite/segredo')
  })
  it('clearNext apaga o destino da conta anterior', () => {
    saveNext('/convite/abc')
    clearNext()
    expect(consumeNext()).toBe('/')
  })
  it('ignora conteúdo corrompido', () => {
    sessionStorage.setItem('obra360.postLoginNext', '{x')
    expect(consumeNext()).toBe('/')
  })
})
