import { expect, it, vi } from 'vitest'
import { handleLoadFailure, isLoadError, RELOAD_KEY } from './loadFailure'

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
