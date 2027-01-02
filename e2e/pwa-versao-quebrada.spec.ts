// Versão publicada que quebra na abertura: "Tentar de novo" sai dela assim que a corrigida está no ar. Sem o boot-guard
// procurar a versão nova, a recarga reabriria a quebrada, guardada pelo service worker. Não usa banco nem login.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { serveBuilds, waitForControlled } from './pwa-support'

const BROKEN = 'dist-e2e-quebrada'

/** Copia o build trocando a entrada por uma que dá erro, com outro nome, como num build de verdade (o precache também muda). */
function buildBroken() {
  cpSync('dist', BROKEN, { recursive: true })
  const entry = readFileSync('dist/index.html', 'utf8').match(/assets\/(index-[\w-]+\.js)/)?.[1]
  if (!entry) throw new Error('dist/index.html sem o arquivo de entrada')
  writeFileSync(path.join(BROKEN, 'assets', 'index-quebrada.js'), 'throw new Error("versão quebrada DEMONSTRATIVA")\n')
  const swap = (name: string, change: (text: string) => string) => {
    const before = readFileSync(path.join('dist', name), 'utf8')
    const after = change(before)
    if (after === before) throw new Error(`dist/${name} sem o trecho a trocar`)
    writeFileSync(path.join(BROKEN, name), after)
  }
  swap('index.html', (html) => html.replaceAll(entry, 'index-quebrada.js'))
  // A revisão do index.html também muda: com a mesma, o service worker corrigido reaproveitaria a cópia quebrada.
  swap('sw.js', (sw) => sw.replaceAll(entry, 'index-quebrada.js')
    .replace(/url:"index\.html",revision:"[\w-]+"/, 'url:"index.html",revision:"quebrada"'))
}

test('versão que não abre: "Tentar de novo" ativa a corrigida, mesmo com uma aba só', async ({ page }) => {
  buildBroken()
  const server = await serveBuilds(Number(process.env.E2E_PWA_DEPLOY_PORT ?? 5186), BROKEN)
  try {
    const retry = page.getByRole('button', { name: 'Tentar de novo' })
    await page.goto(`${server.url}/entrar`)
    await expect(retry).toBeVisible()
    await page.evaluate(() => navigator.serviceWorker.register('/sw.js'))
    await waitForControlled(page)
    await expect(retry).toBeVisible()

    server.use('dist')
    // O problema: a recarga comum continua na versão guardada.
    await page.reload()
    await expect(retry).toBeVisible()
    await retry.click()
    await expect(page.getByRole('button', { name: 'Enviar link de acesso' })).toBeVisible({ timeout: 25_000 })
  } finally {
    await server.close()
    rmSync(BROKEN, { recursive: true, force: true })
  }
})
