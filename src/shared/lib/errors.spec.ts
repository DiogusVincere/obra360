import { expect, it } from 'vitest'
import { errorMessage } from './errors'

it.each([
  'Failed to send a request to the Edge Function',
  'TypeError: Failed to fetch',
  'NetworkError when attempting to fetch resource.',
  'Load failed',
])('falha de rede vira aviso em português: %s', (message) => {
  expect(errorMessage(new Error(message))).toBe('Sem conexão com o servidor. Confira a internet e tente novamente.')
})

it('mensagem do servidor continua igual', () => {
  expect(errorMessage(new Error('Obra indisponível.'))).toBe('Obra indisponível.')
})
