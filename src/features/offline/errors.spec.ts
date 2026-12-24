import { describe, expect, it } from 'vitest'
import { allPreferRefusal, backoffMs, classifyFailure } from './errors'

describe('classifyFailure', () => {
  it('navigator.onLine falso sem resposta do servidor é falha de rede', () => {
    expect(classifyFailure({ code: '', message: 'TypeError: Failed to fetch' }, false)).toBe('network')
    expect(classifyFailure({ message: 'qualquer coisa' }, false)).toBe('network')
  })
  it('resposta do servidor vence o navigator.onLine falso (VPN, WebView, "Tentar de novo")', () => {
    expect(classifyFailure({ code: 'PGRST301', message: 'JWT inválido' }, false)).toBe('session')
    expect(classifyFailure({ status: 401, message: 'Unauthorized' }, false)).toBe('session')
    expect(classifyFailure({ code: '42501', message: 'permission denied', status: 403 }, false)).toBe('rejected')
    expect(classifyFailure({ code: '23514', message: 'Transição inválida' }, false)).toBe('rejected')
    expect(classifyFailure({ status: 503, message: 'x' }, false)).toBe('network')
  })
  it('falha de fetch do PostgREST (code vazio, status 0) é rede', () => {
    expect(classifyFailure({ code: '', message: 'TypeError: Failed to fetch' }, true)).toBe('network')
    expect(classifyFailure({ name: 'AuthRetryableFetchError', status: 0, message: 'x' }, true)).toBe('network')
  })
  it.each(['The network connection was lost.', 'The Internet connection appears to be offline.',
    'A server with the specified hostname could not be found.', 'The request timed out.', 'signal is aborted without reason'])(
    'texto de rede do iPhone e do navegador é rede: %s', (message) => {
      expect(classifyFailure({ code: '', message }, true)).toBe('network')
    })
  it('JWT expirado pede novo login', () => {
    expect(classifyFailure({ code: 'PGRST303', message: 'JWT expired' }, true)).toBe('session')
    expect(classifyFailure({ name: 'AuthSessionMissingError', message: 'Auth session missing!' }, true)).toBe('session')
  })
  it('erro de regra do banco é recusa definitiva', () => {
    expect(classifyFailure({ code: '23514', message: 'Transição inválida' }, true)).toBe('rejected')
    expect(classifyFailure({ code: '42501', message: 'Sem permissão' }, true)).toBe('rejected')
  })
  it('falha passageira do banco é tratada como rede', () => {
    expect(classifyFailure({ code: '40001', message: 'serialization' }, true)).toBe('network')
    expect(classifyFailure({ code: '57P01', message: 'shutdown' }, true)).toBe('network')
  })
  it('HTTP 408, 429 e 5xx sem código SQL ficam na fila', () => {
    for (const status of [408, 429, 500, 502, 503, 504]) {
      expect(classifyFailure({ code: '', message: 'Bad Gateway', status }, true)).toBe('network')
    }
    expect(classifyFailure({ code: 'XX000', message: 'erro interno', status: 500 }, true)).toBe('network')
  })
  it('HTTP 4xx com regra do banco continua recusa', () => {
    expect(classifyFailure({ code: '23514', message: 'Transição inválida', status: 400 }, true)).toBe('rejected')
    expect(classifyFailure({ code: '', message: 'Bad Request', status: 400 }, true)).toBe('rejected')
  })
})

describe('backoffMs', () => {
  it('dobra a cada tentativa e para em 5 minutos', () => {
    expect(backoffMs(1)).toBe(2000)
    expect(backoffMs(3)).toBe(8000)
    expect(backoffMs(30)).toBe(300_000)
  })
})

describe('classifyFailure em funções de servidor', () => {
  it('429 e 5xx são passageiros; 4xx é recusa; sem resposta é rede', () => {
    expect(classifyFailure({ status: 503, message: 'x' }, true)).toBe('network')
    expect(classifyFailure({ status: 429, message: 'x' }, true)).toBe('network')
    expect(classifyFailure({ status: 409, message: 'Obra arquivada' }, true)).toBe('rejected')
    expect(classifyFailure({ name: 'FunctionsFetchError', message: 'Failed to send a request to the Edge Function' }, true))
      .toBe('network')
  })
})

describe('allPreferRefusal', () => {
  const network = { code: '', message: 'TypeError: Failed to fetch' }
  const refused = { code: '42501', message: 'permission denied', status: 403 }
  it('a recusa de uma consulta vence a falha de rede de outra, mesmo chegando depois', async () => {
    const late = new Promise((_, reject) => setTimeout(() => reject(refused), 20))
    await expect(allPreferRefusal([Promise.reject(network), late])).rejects.toEqual(refused)
  })
  it('a recusa sai na hora, mesmo com outra consulta pendurada', async () => {
    await expect(allPreferRefusal([new Promise(() => {}), Promise.reject(refused)])).rejects.toEqual(refused)
  })
  it('só falhas de rede: devolve a primeira', async () => {
    await expect(allPreferRefusal([Promise.resolve(1), Promise.reject(network)])).rejects.toEqual(network)
  })
  it('tudo certo: os valores na ordem', async () => {
    await expect(allPreferRefusal([Promise.resolve(1), Promise.resolve('b')])).resolves.toEqual([1, 'b'])
  })
})
