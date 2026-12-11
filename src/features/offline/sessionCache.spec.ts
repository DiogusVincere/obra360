import { describe, expect, it, vi } from 'vitest'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { watchSessionCache } from './sessionCache'

function setup(stored = false) {
  let emit!: (event: AuthChangeEvent, session: Session | null) => void
  const auth = { onAuthStateChange: vi.fn((cb: typeof emit) => { emit = cb }) }
  const deps = { clearAll: vi.fn(async () => undefined), prune: vi.fn(async () => undefined), onSignedOut: vi.fn(), onSignedIn: vi.fn() }
  const watcher = watchSessionCache(auth, deps, () => stored)
  return { emit: (e: AuthChangeEvent, s: Session | null) => emit(e, s), deps, watcher, auth }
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

  it('sessão vencida com refresh inválido antes do vigia: sem sessão e sem token guardado, limpa ao terminar o init', () => {
    const { deps, watcher } = setup(false)
    watcher.afterInit(null)
    expect(deps.clearAll).toHaveBeenCalledOnce()
  })

  it('sem rede com sessão vencida (token continua guardado): não apaga o cache de quem está no campo', () => {
    const { deps, watcher } = setup(true)
    watcher.afterInit(null)
    expect(deps.clearAll).not.toHaveBeenCalled()
  })

  it('não limpa duas vezes se o SIGNED_OUT já chegou', () => {
    const { emit, deps, watcher } = setup(false)
    emit('SIGNED_OUT', null)
    watcher.afterInit(null)
    expect(deps.clearAll).toHaveBeenCalledOnce()
  })

  it('troca de usuário poda o cache do anterior; login e renovação disparam o envio da fila', () => {
    const { emit, deps, watcher } = setup()
    emit('INITIAL_SESSION', session('a'))
    emit('TOKEN_REFRESHED', session('a'))
    emit('SIGNED_IN', session('b'))
    watcher.afterInit(session('b'))
    expect(deps.prune.mock.calls).toEqual([['a'], ['b']])
    expect(deps.onSignedIn).toHaveBeenCalledTimes(2)
    expect(deps.clearAll).not.toHaveBeenCalled()
  })
})
