// Publicação do PWA (ADR-0016): service worker de desligamento e CSP na revisão do precache.
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import { headersInRevision } from '../../scripts/security-headers'

it('desligamento: ativa na hora, apaga só o Cache Storage, sai do aparelho e não responde requisições', async () => {
  const listeners: Record<string, (event: { waitUntil: (p: Promise<unknown>) => void }) => void> = {}
  const self = { skipWaiting: vi.fn(), registration: { unregister: vi.fn(async () => true) },
    addEventListener: (type: string, fn: (typeof listeners)[string]) => { listeners[type] = fn } }
  const caches = { keys: async () => ['workbox-precache-v2'], delete: vi.fn(async () => true) }
  // Sem indexedDB no contexto: se o arquivo o usasse, daria erro aqui.
  runInNewContext(readFileSync('scripts/sw-desligamento.js', 'utf8'), { self, caches })
  expect(Object.keys(listeners).sort()).toEqual(['activate', 'install'])
  let done: Promise<unknown> = Promise.resolve()
  const event = { waitUntil: (p: Promise<unknown>) => { done = p } }
  listeners.install!(event)
  expect(self.skipWaiting).toHaveBeenCalledOnce()
  listeners.activate!(event)
  await done
  expect(caches.delete).toHaveBeenCalledWith('workbox-precache-v2')
  expect(self.registration.unregister).toHaveBeenCalledOnce()
})

it('mudar só os cabeçalhos muda a revisão do index.html, e de mais nada', () => {
  const entries = [{ url: 'index.html', revision: 'a' }, { url: 'assets/x.js', revision: null }]
  const before = headersInRevision(entries, 'CSP 1')
  const after = headersInRevision(entries, 'CSP 2')
  expect(headersInRevision(entries, 'CSP 1')).toEqual(before)
  expect(after[0]!.revision).not.toBe(before[0]!.revision)
  expect(after[1]).toEqual(entries[1])
  expect(() => headersInRevision([entries[1]!], 'CSP 1')).toThrow('index.html')
})
