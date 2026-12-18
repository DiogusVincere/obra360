import { describe, expect, it } from 'vitest'
import { contactEmail } from './contactEmail'

describe('contactEmail (canal do titular, US-33)', () => {
  it('aceita um e-mail e tira espaços das pontas', () => {
    expect(contactEmail(' lgpd@example.com ')).toBe('lgpd@example.com')
  })
  it.each([undefined, '', 'sem-arroba', 'a@b', 'x@y.com?subject=1 2', '<a@b.com>',
    'a@b.com?cc=x@example.com', 'a@b.com,c@d.com', 'a@b.com;c@d.com', 'a@b.com&x=1', 'a@b.com#x'])('ausente ou malformado (%s) vira vazio', (raw) => {
    expect(contactEmail(raw)).toBe('')
  })
})
