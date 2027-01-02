import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { portalLoadError, withTimeout } from './loadError'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('sem conexão, sessão vencida, sem acesso e erro inesperado dizem coisas diferentes, cada um com a ação certa', () => {
  const network = portalLoadError(new TypeError('Failed to fetch'), 'as suas obras')
  expect(network).toContain('Sem conexão com o servidor')
  expect(network).toContain('Tentar novamente')
  expect(portalLoadError({ status: 401, message: 'JWT expired' }, 'a obra')).toContain('Sua sessão terminou')
  const denied = portalLoadError({ code: '42501', message: 'permission denied' }, 'os documentos')
  expect(denied).toContain('não tem acesso')
  expect(denied).not.toContain('internet')
  const other = portalLoadError({ code: 'XX000', message: 'algo' }, 'as fotos')
  expect(other).toContain('inesperado')
  expect(other).not.toContain('internet')
  expect(other).toContain('as fotos')
})

it('leitura que passa do prazo vira erro de conexão; a que chega a tempo segue', async () => {
  const slow = withTimeout(new Promise<string>(() => undefined), 1000)
  const caught = slow.catch((e: unknown) => e)
  await vi.advanceTimersByTimeAsync(1000)
  expect(portalLoadError(await caught, 'a obra')).toContain('Sem conexão')
  const fast = withTimeout(Promise.resolve('ok'), 1000)
  await expect(fast).resolves.toBe('ok')
})
