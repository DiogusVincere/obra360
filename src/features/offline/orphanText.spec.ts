import { describe, expect, it } from 'vitest'
import { orphanText } from './orphanText'

describe('orphanText', () => {
  it('singular concorda', () => {
    expect(orphanText(1)).toContain('1 envio guardado')
    expect(orphanText(1)).toContain('enviá-lo')
    expect(orphanText(1)).not.toMatch(/guardados|enviá-los/)
  })
  it('plural concorda', () => {
    expect(orphanText(3)).toContain('3 envios guardados')
    expect(orphanText(3)).toContain('enviá-los')
  })
})
