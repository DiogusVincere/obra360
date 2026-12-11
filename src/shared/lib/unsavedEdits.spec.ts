import { describe, expect, it } from 'vitest'
import { effectScope } from 'vue'
import { hasUnsavedEdits, trackUnsavedEdits } from './unsavedEdits'

describe('unsavedEdits', () => {
  it('conta só as telas montadas e sai ao desmontar', () => {
    let dirty = true
    const scope = effectScope()
    scope.run(() => trackUnsavedEdits(() => dirty))
    expect(hasUnsavedEdits()).toBe(true)
    dirty = false
    expect(hasUnsavedEdits()).toBe(false)
    dirty = true
    scope.stop()
    expect(hasUnsavedEdits()).toBe(false)
  })
  it('tela cuja checagem lança não conta', () => {
    const scope = effectScope()
    scope.run(() => trackUnsavedEdits(() => { throw new Error('x') }))
    expect(hasUnsavedEdits()).toBe(false)
    scope.stop()
  })
})
