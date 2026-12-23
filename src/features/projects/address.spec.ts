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
