import { describe, expect, it, vi } from 'vitest'
import { classifyIdentityChange, handleIdentityChange, SETTLE_TIMEOUT_MS } from './identity'

const deps = (path: string) => ({ freeze: vi.fn(), clearNext: vi.fn(), go: vi.fn(), path: () => path })

describe('classifyIdentityChange', () => {
  it.each([
    [null, null, 'none'], [null, 'a', 'none'], ['a', 'a', 'none'], ['a', null, 'lost'], ['a', 'b', 'switched'],
  ] as const)('%s -> %s = %s', (prev, next, expected) => expect(classifyIdentityChange(prev, next)).toBe(expected))
})

describe('handleIdentityChange', () => {
  it('sem mudança não faz nada', async () => {
    const d = deps('/org/1/obras/2/eap')
    expect(await handleIdentityChange('none', d)).toBeNull()
    expect(d.freeze).not.toHaveBeenCalled()
    expect(d.go).not.toHaveBeenCalled()
  })

  it('sessão perdida numa tela de A: congela a fila, apaga o destino, guarda só o caminho e recarrega em /entrar limpo', async () => {
    const saveResume = vi.fn()
    const d = { ...deps('/org/1/obras/2/eap?token=segredo#x'), saveResume }
    expect(await handleIdentityChange('lost', d)).toBe('/entrar')
    expect(saveResume).toHaveBeenCalledWith('/org/1/obras/2/eap')
    expect(d.freeze).toHaveBeenCalledOnce()
    expect(d.clearNext).toHaveBeenCalledOnce()
  })

  it('rota de convite nunca vira next', async () => {
    const saveResume = vi.fn()
    expect(await handleIdentityChange('lost', { ...deps('/convite/TOKEN-SECRETO'), saveResume })).toBe('/entrar')
    expect(saveResume).not.toHaveBeenCalled()
  })

  it('"Sair" pedido pelo usuário e telas públicas vão a /entrar limpo', async () => {
    expect(await handleIdentityChange('lost', deps('/org/1'), { intentional: true })).toBe('/entrar')
    expect(await handleIdentityChange('lost', deps('/entrar'))).toBe('/entrar')
    expect(await handleIdentityChange('lost', deps('/auth/callback?code=x'))).toBe('/entrar')
  })

  it('outra pessoa assumiu (B): recarrega no início, nunca na tela de A', async () => {
    const d = deps('/org/1/obras/2/eap')
    expect(await handleIdentityChange('switched', d)).toBe('/')
    expect(d.freeze).toHaveBeenCalledOnce()
  })

  it('B entrou pelo retorno do link: não reaproveita o code, não apaga o destino de B e vai a ele', async () => {
    const d = { ...deps('/auth/callback?code=abc'), consumeNext: vi.fn(() => '/org/9') }
    expect(await handleIdentityChange('switched', d)).toBe('/org/9')
    expect(d.clearNext).not.toHaveBeenCalled()
    expect(d.go).toHaveBeenCalledWith('/org/9')
  })

  it('espera a limpeza do cache antes de recarregar', async () => {
    const order: string[] = []
    let finish!: () => void
    const d = { ...deps('/org/1'), settle: () => new Promise<void>((r) => { finish = () => { order.push('limpou'); r() } }) }
    d.go.mockImplementation(() => order.push('recarregou'))
    const done = handleIdentityChange('lost', d)
    await Promise.resolve()
    expect(d.go).not.toHaveBeenCalled()
    finish()
    await done
    expect(order).toEqual(['limpou', 'recarregou'])
  })

  it('limpeza travada: recarrega depois do teto', async () => {
    vi.useFakeTimers()
    const d = { ...deps('/org/1'), settle: () => new Promise<void>(() => undefined) }
    const done = handleIdentityChange('lost', d)
    await vi.advanceTimersByTimeAsync(SETTLE_TIMEOUT_MS)
    await done
    expect(d.go).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })

  it('esconde a tela na hora, antes de esperar a limpeza', async () => {
    const order: string[] = []
    let finish!: () => void
    const d = { ...deps('/org/1'), begin: () => order.push('oculta'), settle: () => new Promise<void>((r) => { finish = r }) }
    d.go.mockImplementation(() => order.push('recarrega'))
    const done = handleIdentityChange('switched', d)
    await Promise.resolve()
    expect(order).toEqual(['oculta'])
    finish()
    await done
    expect(order).toEqual(['oculta', 'recarrega'])
  })

  it('convite em maiúsculas também não vira destino', async () => {
    const saveResume = vi.fn()
    await handleIdentityChange('lost', { ...deps('/CONVITE/TOKEN'), saveResume })
    expect(saveResume).not.toHaveBeenCalled()
  })

  it('falha de armazenamento (consumeNext lança) não impede o reload', async () => {
    const d = { ...deps('/auth/callback'), consumeNext: () => { throw new Error('bloqueado') } }
    expect(await handleIdentityChange('switched', d)).toBe('/')
    expect(d.go).toHaveBeenCalledWith('/')
  })
})
