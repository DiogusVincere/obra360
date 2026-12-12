import { afterEach, describe, expect, it, vi } from 'vitest'
import { onIdentityTransition, resetTransitionForTests, runTransitionHooks } from './transition'

afterEach(resetTransitionForTests)

describe('ganchos da troca de identidade', () => {
  it('roda todos, mesmo que um falhe', async () => {
    const ok = vi.fn()
    onIdentityTransition(() => { throw new Error('falhou') })
    onIdentityTransition(ok)
    await runTransitionHooks()
    expect(ok).toHaveBeenCalledOnce()
  })
  it('gancho removido não roda', async () => {
    const fn = vi.fn()
    onIdentityTransition(fn)()
    await runTransitionHooks()
    expect(fn).not.toHaveBeenCalled()
  })
})
