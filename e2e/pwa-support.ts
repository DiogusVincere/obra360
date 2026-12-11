// Apoio aos E2E de PWA: rodam contra `vite build && vite preview` (o service worker não existe no `vite dev`).
import { readFileSync, writeFileSync } from 'node:fs'
import type { Page } from '@playwright/test'

export const PWA_URL = `http://localhost:${process.env.E2E_PWA_PORT ?? 5184}`

/** Espera o service worker ficar ativo e controlando a página (recarrega uma vez, pois não há clients.claim). */
export async function waitForControlled(page: Page) {
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    if (reg.active?.state !== 'activated') {
      await new Promise<void>((resolve) => reg.active?.addEventListener('statechange', () => {
        if (reg.active?.state === 'activated') resolve()
      }))
    }
  })
  if (!await page.evaluate(() => !!navigator.serviceWorker.controller)) await page.reload()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
}

/** Chaves das entradas de todas as caches (URLs). */
export function cacheUrls(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const urls: string[] = []
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) urls.push(req.url)
    }
    return urls
  })
}

/**
 * Simula o deploy de uma versão nova: troca um caractere de uma `revision` do precache em `dist/sw.js`.
 * O tamanho do arquivo não muda (o `vite preview` guarda os cabeçalhos da partida). Devolve a função que restaura.
 */
export function publishNewServiceWorker(): () => void {
  const file = 'dist/sw.js'
  const original = readFileSync(file, 'utf8')
  const bumped = original.replace(/revision:"([0-9a-f]*)([0-9a-f])"/, (_m, head: string, last: string) =>
    `revision:"${head}${last === '0' ? '1' : '0'}"`)
  if (bumped === original) throw new Error('dist/sw.js sem revision para trocar')
  writeFileSync(file, bumped)
  return () => writeFileSync(file, original)
}

/** Pede ao navegador que procure versão nova do service worker. */
export async function checkForUpdate(page: Page) {
  await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update() })
}

/** Há um service worker novo esperando (versão N+1 instalada, N ainda em uso)? */
export async function hasWaitingWorker(page: Page): Promise<boolean | null> {
  try {
    return await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)
  } catch {
    return null // página recarregando (Atualizar): o expect.poll tenta de novo
  }
}
