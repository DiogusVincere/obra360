import { describe, expect, it } from 'vitest'
import { effectScope, ref } from 'vue'
import { hasUnsavedEdits, trackUnsavedEdits, trackUnsavedForm } from './unsavedEdits'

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
  it('formulário conta a partir do último valor salvo e só enquanto aberto', () => {
    const form = ref({ nome: '' })
    let open = true
    const scope = effectScope()
    const markSaved = scope.run(() => trackUnsavedForm(() => form.value, () => open))!
    expect(hasUnsavedEdits()).toBe(false)
    form.value.nome = 'DEMONSTRATIVO'
    expect(hasUnsavedEdits()).toBe(true)
    open = false
    expect(hasUnsavedEdits()).toBe(false)
    open = true
    markSaved()
    expect(hasUnsavedEdits()).toBe(false)
    form.value.nome = ''
    expect(hasUnsavedEdits()).toBe(true)
    scope.stop()
  })
  it('tela cuja checagem lança não conta', () => {
    const scope = effectScope()
    scope.run(() => trackUnsavedEdits(() => { throw new Error('x') }))
    expect(hasUnsavedEdits()).toBe(false)
    scope.stop()
  })
})
