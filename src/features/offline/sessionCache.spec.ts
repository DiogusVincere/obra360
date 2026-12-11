import { describe, expect, it, vi } from 'vitest'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { watchSessionCache } from './sessionCache'

function setup({ stored = false, hasData = true }: { stored?: boolean | (() => boolean); hasData?: boolean } = {}) {
  let emit!: (event: AuthChangeEvent, session: Session | null) => void
  const unsubscribe = vi.fn()
  const auth = { onAuthStateChange: vi.fn((cb: typeof emit) => { emit = cb; return { data: { subscription: { unsubscribe } } } }) }
  const deps = { clearAll: vi.fn(async () => undefined), prune: vi.fn(async () => undefined),
    hasData: vi.fn(async () => hasData), onSignedOut: vi.fn(), onSignedIn: vi.fn() }
  const watcher = watchSessionCache(auth, deps, typeof stored === 'function' ? stored : () => stored)
  return { emit: (e: AuthChangeEvent, s: Session | null) => emit(e, s), deps, watcher, auth, unsubscribe }
}
const session = (id: string) => ({ user: { id } }) as Session

describe('cache de leitura acompanha a sessão', () => {
  it('registra o vigia na hora (antes da leitura da sessão) e limpa tudo no SIGNED_OUT', () => {
    const { emit, deps, auth } = setup()
    expect(auth.onAuthStateChange).toHaveBeenCalledOnce()
    emit('SIGNED_OUT', null)
    expect(deps.clearAll).toHaveBeenCalledOnce()
    expect(deps.onSignedOut).toHaveBeenCalledOnce()
  })

  it('sessão vencida com refresh inválido antes do vigia: sem sessão e sem token guardado, limpa ao terminar o init', async () => {
    const { deps, watcher } = setup()
    await watcher.afterInit(null)
    expect(deps.clearAll).toHaveBeenCalledOnce()
    expect(deps.onSignedOut).toHaveBeenCalledOnce()
  })

  it('aparelho que nunca guardou cache (1ª visita, /entrar): não limpa nem abre o banco local', async () => {
    const { deps, watcher } = setup({ hasData: false })
    await watcher.afterInit(null)
    expect(deps.hasData).toHaveBeenCalledOnce()
    expect(deps.clearAll).not.toHaveBeenCalled()
    expect(deps.onSignedOut).not.toHaveBeenCalled()
  })

  it('sem rede com sessão vencida (token continua guardado): não apaga o cache de quem está no campo', async () => {
    const { deps, watcher } = setup({ stored: true })
    await watcher.afterInit(null)
    expect(deps.clearAll).not.toHaveBeenCalled()
  })

  it('INITIAL_SESSION vazia com token guardado e depois SIGNED_OUT: limpa uma vez', async () => {
    const { emit, deps, watcher } = setup({ stored: true })
    emit('INITIAL_SESSION', null)
    await watcher.afterInit(null)
    expect(deps.clearAll).not.toHaveBeenCalled()
    emit('SIGNED_OUT', null)
    expect(deps.clearAll).toHaveBeenCalledOnce()
  })

  it('não limpa duas vezes se o SIGNED_OUT já limpou', async () => {
    const { emit, deps, watcher } = setup()
    emit('SIGNED_OUT', null)
    await watcher.afterInit(null)
    expect(deps.clearAll).toHaveBeenCalledOnce()
  })

  it('limpeza que falhou no SIGNED_OUT não derruba o fluxo e é tentada de novo ao terminar o init', async () => {
    const { emit, deps, watcher } = setup()
    deps.clearAll.mockRejectedValueOnce(new Error('IndexedDB indisponível'))
    emit('SIGNED_OUT', null)
    expect(deps.onSignedOut).toHaveBeenCalledOnce()
    await watcher.afterInit(null)
    expect(deps.clearAll).toHaveBeenCalledTimes(2)
  })

  it('localStorage bloqueado pelo navegador não impede a abertura', async () => {
    const { deps, watcher } = setup({ stored: () => { throw new DOMException('bloqueado', 'SecurityError') } })
    await expect(watcher.afterInit(null)).resolves.toBeUndefined()
    expect(deps.clearAll).toHaveBeenCalledOnce()
  })

  it('troca de usuário poda o cache do anterior; login e renovação disparam o envio da fila', async () => {
    const { emit, deps, watcher } = setup()
    emit('INITIAL_SESSION', session('a'))
    emit('TOKEN_REFRESHED', session('a'))
    emit('SIGNED_IN', session('b'))
    await watcher.afterInit(session('b'))
    expect(deps.prune.mock.calls).toEqual([['a'], ['b']])
    expect(deps.onSignedIn).toHaveBeenCalledTimes(2)
    expect(deps.clearAll).not.toHaveBeenCalled()
  })

  it('stop() cancela a inscrição no supabase-js', () => {
    const { watcher, unsubscribe } = setup()
    watcher.stop()
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
})
