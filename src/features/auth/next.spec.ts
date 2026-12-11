import { beforeEach, describe, expect, it } from 'vitest'
import { bindNextEmail, clearNext, consumeNext, NEXT_TTL_MS, safeNext, saveNext } from './next'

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
  it('devolve o destino uma única vez, para o e-mail ligado (sem diferenciar caixa/espaço)', () => {
    saveNext('/convite/abc', sessionStorage, Date.now(), ' A@X.com ')
    expect(consumeNext('a@x.com')).toBe('/convite/abc')
    expect(consumeNext('a@x.com')).toBe('/')
  })
  it('expira após 15 minutos', () => {
    saveNext('/convite/abc', sessionStorage, 0, 'a@x.com')
    expect(consumeNext('a@x.com', sessionStorage, NEXT_TTL_MS + 1)).toBe('/')
    saveNext('/convite/abc', sessionStorage, 0, 'a@x.com')
    expect(consumeNext('a@x.com', sessionStorage, NEXT_TTL_MS - 1)).toBe('/convite/abc')
  })
  it('fica só na aba (sessionStorage): não vai para o localStorage compartilhado com outras contas', () => {
    saveNext('/convite/segredo')
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.getItem('obra360.postLoginNext')).toContain('/convite/segredo')
  })
  it('clearNext apaga o destino da conta anterior', () => {
    saveNext('/convite/abc', sessionStorage, Date.now(), 'a@x.com')
    clearNext()
    expect(consumeNext('a@x.com')).toBe('/')
  })
  it('ignora conteúdo corrompido', () => {
    sessionStorage.setItem('obra360.postLoginNext', '{x')
    expect(consumeNext('a@x.com')).toBe('/')
    bindNextEmail('a@x.com')
  })

  describe('destino ligado ao e-mail', () => {
    it('variante 1: destino sem e-mail passa a valer para o e-mail que pediu o link', () => {
      saveNext('/convite/abc')
      bindNextEmail('A@x.com')
      expect(consumeNext('a@x.com')).toBe('/convite/abc')
    })
    it('variante 2: destino ligado a outro e-mail é descartado quando outra pessoa pede o link', () => {
      saveNext('/convite/abc')
      bindNextEmail('a@x.com')
      bindNextEmail('b@x.com')
      expect(consumeNext('b@x.com')).toBe('/')
      expect(consumeNext('a@x.com')).toBe('/')
    })
    it('variante 3: B entra pelo link de outra aba sem pedir nada aqui: não herda o destino de A', () => {
      saveNext('/convite/abc')
      bindNextEmail('a@x.com')
      expect(consumeNext('b@x.com')).toBe('/')
    })
    it('destino que nunca foi ligado a um e-mail não vale para ninguém', () => {
      saveNext('/convite/abc')
      expect(consumeNext('a@x.com')).toBe('/')
    })
    it('o mesmo e-mail pedindo de novo mantém o destino', () => {
      saveNext('/convite/abc', sessionStorage, Date.now(), 'a@x.com')
      bindNextEmail(' A@x.com')
      expect(consumeNext('a@x.com')).toBe('/convite/abc')
    })
  })
})
