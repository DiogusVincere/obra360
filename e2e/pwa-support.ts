// Apoio aos E2E de PWA: rodam contra `vite build && vite preview` (o service worker não existe no `vite dev`).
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
