// Apoio aos E2E de PWA: rodam contra `vite build && vite preview` (o service worker não existe no `vite dev`).
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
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

/** JPEG real gerado no navegador (DEMONSTRATIVO, sem EXIF). */
export async function demoJpeg(page: Page, label: string) {
  const base64 = await page.evaluate((text) => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 480
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
    ctx.fillStyle = '#1b4332'
    ctx.fillRect(0, 0, 640, 480)
    ctx.fillStyle = '#fff'
    ctx.font = 'bold 40px sans-serif'
    ctx.fillText(text, 40, 240)
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1] as string
  }, label)
  return { name: `${label}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') }
}

/**
 * Retrato da fila offline lido direto do IndexedDB (todos os stores menos o cache de leitura). Bytes (Blob,
 * ArrayBuffer) viram { size, sha256 } para comparar o conteúdo dos anexos antes e depois da atualização. Os campos de
 * tentativa de envio (attempts, status, next_attempt_at, last_error) ficam fora: mudam a cada tentativa sem rede.
 */
export function outboxSnapshot(page: Page): Promise<Record<string, unknown[]>> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('obra360-offline')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
    const plain = async (v: unknown): Promise<unknown> => {
      if (v instanceof Blob) return { size: v.size, type: v.type, sha256: hex(await crypto.subtle.digest('SHA-256', await v.arrayBuffer())) }
      if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
        const bytes = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength)
        return { size: bytes.byteLength, sha256: hex(await crypto.subtle.digest('SHA-256', bytes.slice())) }
      }
      if (Array.isArray(v)) return Promise.all(v.map(plain))
      if (v && typeof v === 'object') {
        const out: Record<string, unknown> = {}
        for (const [k, x] of Object.entries(v)) out[k] = await plain(x)
        return out
      }
      return v
    }
    const out: Record<string, unknown[]> = {}
    for (const name of [...db.objectStoreNames].filter((n) => n !== 'cache')) {
      const rows = await new Promise<unknown[]>((resolve, reject) => {
        const req = db.transaction(name).objectStore(name).getAll()
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      const retry = ['attempts', 'status', 'next_attempt_at', 'last_error']
      out[name] = await Promise.all(rows.map(async (row) => {
        const value = await plain(row)
        if (name === 'outbox' && value && typeof value === 'object') for (const k of retry) delete (value as Record<string, unknown>)[k]
        return value
      }))
    }
    db.close()
    return out
  })
}

/** Gera um 2º build real (outro nome do app → outros hashes e outro precache) em `outDir`. */
export function buildNextVersion(outDir: string, appName: string, args: string[] = []) {
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', outDir, '--emptyOutDir', ...args], {
    stdio: 'pipe',
    env: {
      ...process.env,
      VITE_SUPABASE_URL: process.env.E2E_SUPABASE_URL,
      VITE_SUPABASE_ANON_KEY: process.env.E2E_ANON_KEY,
      VITE_APP_NAME: appName,
    },
  })
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
  '.json': 'application/json' }

/**
 * Servidor estático com o build trocável (como um deploy: mesma origem, arquivos novos). Rotas sem extensão
 * recebem o index.html, como no `vite preview`. Escuta só no loopback.
 */
export async function serveBuilds(port: number, firstDir: string) {
  let root = path.resolve(firstDir)
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    let file = path.join(root, pathname === '/' ? 'index.html' : pathname)
    const rel = path.relative(root, file)
    if (rel.startsWith('..') || path.isAbsolute(rel)) { res.statusCode = 404; res.end(); return }
    if (!existsSync(file) || statSync(file).isDirectory()) {
      if (path.extname(pathname)) { res.statusCode = 404; res.end(); return }
      file = path.join(root, 'index.html')
    }
    res.setHeader('content-type', TYPES[path.extname(file)] ?? 'application/octet-stream')
    res.setHeader('cache-control', 'no-cache')
    res.end(readFileSync(file))
  })
  await new Promise<void>((resolve) => server.listen(port, 'localhost', resolve))
  return {
    url: `http://localhost:${port}`,
    use(dir: string) { root = path.resolve(dir) },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}
