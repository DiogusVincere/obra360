import { expect, it, vi } from 'vitest'
import { handleLoadFailure, installLoadFailureHandlers, isLoadError, RELOAD_KEY } from './loadFailure'

const memory = () => {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
}

it('reconhece erro de download de chunk e ignora os demais', () => {
  expect(isLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/a.js'))).toBe(true)
  expect(isLoadError(new Error('error loading dynamically imported module'))).toBe(true)
  expect(isLoadError(new Error('Importing a module script failed.'))).toBe(true)
  expect(isLoadError(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true)
  expect(isLoadError(new Error('Cannot read properties of undefined'))).toBe(false)
  // Consulta ao servidor sem rede não é falha de chunk.
  expect(isLoadError(new TypeError('Failed to fetch'))).toBe(false)
  expect(isLoadError(undefined)).toBe(false)
})

it('primeira falha recarrega sozinha e marca a sessão; a segunda mostra a tela de falha', () => {
  const storage = memory()
  const reload = vi.fn()
  const show = vi.fn()
  expect(handleLoadFailure({ storage, reload, show })).toBe(true)
  expect(storage.getItem(RELOAD_KEY)).toBe('1')
  expect(reload).toHaveBeenCalledTimes(1)
  expect(show).not.toHaveBeenCalled()
  expect(handleLoadFailure({ storage, reload, show })).toBe(false)
  expect(reload).toHaveBeenCalledTimes(1)
  expect(show).toHaveBeenCalledTimes(1)
})

it('sem sessionStorage não recarrega (evita laço) e mostra a falha', () => {
  const storage = { getItem: () => { throw new Error('bloqueado') }, setItem: () => undefined }
  const reload = vi.fn()
  const show = vi.fn()
  expect(handleLoadFailure({ storage, reload, show })).toBe(false)
  expect(reload).not.toHaveBeenCalled()
  expect(show).toHaveBeenCalledTimes(1)
})

it('só a falha de rota conta: chunk opcional que não baixa (fonte, fila) não recarrega nem troca a tela', () => {
  let onError!: (error: unknown) => void
  const show = vi.fn()
  // Recarga automática já usada nesta sessão: qualquer falha tratada mostraria a tela.
  window.sessionStorage.setItem(RELOAD_KEY, '1')
  installLoadFailureHandlers({ onError: (handler) => { onError = handler } }, show)

  const event = new Event('vite:preloadError', { cancelable: true })
  window.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(false)
  expect(show).not.toHaveBeenCalled()

  onError(new Error('Unable to preload CSS for /assets/LoginView.css'))
  expect(show).toHaveBeenCalledTimes(1)
  window.sessionStorage.removeItem(RELOAD_KEY)
})
