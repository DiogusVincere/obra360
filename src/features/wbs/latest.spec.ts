import { describe, expect, it } from 'vitest'
import { latestOnly } from './latest'

describe('latestOnly', () => {
  it('só a consulta mais recente continua válida', () => {
    const guard = latestOnly()
    const first = guard.start()
    const second = guard.start()
    expect(first()).toBe(false)
    expect(second()).toBe(true)
  })

  it('resposta antiga que chega depois da nova é descartada', async () => {
    const guard = latestOnly()
    let shown: string | null = null
    const run = async (value: string, delay: number) => {
      const isCurrent = guard.start()
      await new Promise((r) => setTimeout(r, delay))
      if (isCurrent()) shown = value
    }
    await Promise.all([run('antiga', 20), run('nova', 0)])
    expect(shown).toBe('nova')
  })

  it('invalidate descarta todas as pendentes (tela desmontada)', () => {
    const guard = latestOnly()
    const pending = guard.start()
    guard.invalidate()
    expect(pending()).toBe(false)
  })
})
