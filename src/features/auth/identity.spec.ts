import { describe, expect, it, vi } from 'vitest'
import { classifyIdentityChange, handleIdentityChange } from './identity'

const deps = (path: string) => ({ freeze: vi.fn(), clearNext: vi.fn(), go: vi.fn(), path: () => path })

describe('classifyIdentityChange', () => {
  it.each([
    [null, null, 'none'], [null, 'a', 'none'], ['a', 'a', 'none'], ['a', null, 'lost'], ['a', 'b', 'switched'],
  ] as const)('%s -> %s = %s', (prev, next, expected) => expect(classifyIdentityChange(prev, next)).toBe(expected))
})

describe('handleIdentityChange', () => {
  it('sem mudança não faz nada', () => {
    const d = deps('/org/1/obras/2/eap')
    expect(handleIdentityChange('none', d)).toBeNull()
    expect(d.freeze).not.toHaveBeenCalled()
    expect(d.go).not.toHaveBeenCalled()
  })

  it('sessão perdida numa tela de A: congela a fila, apaga o destino e recarrega em /entrar guardando o caminho', () => {
    const d = deps('/org/1/obras/2/eap?x=1')
    expect(handleIdentityChange('lost', d)).toBe('/entrar?next=%2Forg%2F1%2Fobras%2F2%2Feap%3Fx%3D1')
    expect(d.freeze).toHaveBeenCalledOnce()
    expect(d.clearNext).toHaveBeenCalledOnce()
    expect(d.go).toHaveBeenCalledWith('/entrar?next=%2Forg%2F1%2Fobras%2F2%2Feap%3Fx%3D1')
  })

  it('"Sair" pedido pelo usuário vai a /entrar limpo, sem destino', () => {
    const d = deps('/org/1')
    expect(handleIdentityChange('lost', d, { intentional: true })).toBe('/entrar')
  })

  it('já em tela pública: /entrar sem destino', () => {
    expect(handleIdentityChange('lost', deps('/entrar'))).toBe('/entrar')
    expect(handleIdentityChange('lost', deps('/auth/callback'))).toBe('/entrar')
  })

  it('outra pessoa assumiu (B): recarrega no início, nunca na tela de A', () => {
    const d = deps('/org/1/obras/2/eap')
    expect(handleIdentityChange('switched', d)).toBe('/')
    expect(d.freeze).toHaveBeenCalledOnce()
    expect(d.go).toHaveBeenCalledWith('/')
  })

  it('B entrou pelo retorno do link: recarrega o retorno para consumir o destino de B', () => {
    expect(handleIdentityChange('switched', deps('/auth/callback'))).toBe('/auth/callback')
  })
})
