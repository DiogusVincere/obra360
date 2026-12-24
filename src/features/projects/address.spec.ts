import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { readAddress, writeAddress } from './address'

const place = { neighborhood: ' Centro ', city: 'Curitiba', state: 'pr' }

it('grava texto, bairro, cidade e UF e lê de volta', () => {
  const saved = writeAddress(null, ' Rua DEMONSTRATIVA, 10 ', place)
  expect(saved).toEqual({ text: 'Rua DEMONSTRATIVA, 10', neighborhood: 'Centro', city: 'Curitiba', state: 'PR' })
  expect(readAddress(saved)).toEqual({ text: 'Rua DEMONSTRATIVA, 10', neighborhood: 'Centro', city: 'Curitiba', state: 'PR' })
})

it('preserva as outras chaves que já estavam no endereço', () => {
  const saved = writeAddress({ text: 'antigo', cep: '80000-000', geo: { lat: 1 } }, 'novo', place)
  expect(saved).toMatchObject({ text: 'novo', cep: '80000-000', geo: { lat: 1 }, city: 'Curitiba' })
})

it('campo esvaziado tira a chave; endereço antigo só com texto não ganha bairro nem cidade', () => {
  expect(writeAddress({ text: 'x', city: 'Curitiba', state: 'PR' }, 'x', { neighborhood: '', city: '', state: '' })).toEqual({ text: 'x' })
  expect(readAddress({ text: 'Rua A, Centro, Curitiba/PR' })).toEqual({ text: 'Rua A, Centro, Curitiba/PR', neighborhood: '', city: '', state: '' })
  expect(readAddress(null)).toEqual({ text: '', neighborhood: '', city: '', state: '' })
})

// Liga a ficha ao portal: as chaves que `writeAddress` grava são exatamente as que a função do portal lê (e ela não lê `text`).
it('as chaves de bairro, cidade e UF são as mesmas que app.portal_address_summary lê, e o texto livre não', () => {
  const sql = readFileSync('supabase/migrations/20270101000100_portal_endereco_resumido.sql', 'utf8')
  const lidas = [...sql.matchAll(/p_address ->> '(\w+)'/g)].map((m) => m[1])
  const gravadas = Object.keys(writeAddress(null, 'Rua DEMONSTRATIVA, 10', { neighborhood: 'Centro', city: 'Curitiba', state: 'PR' }))
  expect(new Set(lidas)).toEqual(new Set(['neighborhood', 'city', 'state']))
  expect(gravadas.filter((chave) => lidas.includes(chave)).sort()).toEqual(['city', 'neighborhood', 'state'])
  expect(lidas).not.toContain('text')
})
