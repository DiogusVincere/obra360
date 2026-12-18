import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { photoTimeoutMs } from '@/features/photos/offline'
import { db } from './db'
import { classifyFailure } from './errors'
import { enqueue, flush, registerHandler, resetSyncForTests, RPC_TIMEOUT_MS, setUserProvider, submit, syncState } from './sync'

const item = { type: 't', org_id: 'org', payload: {}, label: 'Envio DEMONSTRATIVO' }
const never = () => new Promise<void>(() => {})

beforeEach(async () => {
  resetSyncForTests()
  setUserProvider(async () => 'user')
  vi.stubGlobal('navigator', { onLine: true })
  await db.outbox.clear()
})
afterEach(() => {
  resetSyncForTests()
  vi.unstubAllGlobals()
})

it('requisição que nunca responde é cancelada, o item fica na fila e a tela é liberada', async () => {
  let signal: AbortSignal | undefined
  registerHandler('t', (_p, _o, _c, s) => { signal = s; return never() }, { timeoutMs: () => 20 })
  expect(await submit(item)).toBe('queued')
  expect(signal?.aborted).toBe(true)
  expect(syncState.sending).toBe(false)
  expect(await db.outbox.toArray()).toMatchObject([{ status: 'pending', attempts: 1,
    last_error: expect.stringContaining('demorou demais') }])
})

it('aplicado no servidor e com a resposta perdida: reenvia o mesmo op_id e aplica uma vez só', async () => {
  const applied = new Set<string>()
  const sent: string[] = []
  registerHandler('t', async (_p, op) => {
    sent.push(op.op_id)
    applied.add(op.op_id) // o servidor é idempotente pelo identificador (pgTAP 09, 11, 12 e 13)
    if (sent.length === 1) await never()
  }, { timeoutMs: () => 20 })
  await enqueue(item, 'user')
  await flush({ force: true })
  await flush({ force: true })
  expect(sent).toHaveLength(2)
  expect(sent[1]).toBe(sent[0])
  expect(applied.size).toBe(1)
  expect(await db.outbox.count()).toBe(0)
})

it('envio lento dentro do limite maior do seu tipo não é cortado', async () => {
  let aborted = false
  registerHandler('t', async (_p, _o, _c, signal) => {
    await new Promise((resolve) => setTimeout(resolve, 60))
    aborted = signal.aborted
  }, { timeoutMs: () => 2000 })
  expect(await submit(item)).toBe('sent')
  expect(aborted).toBe(false)
})

it('o limite da foto cresce com o tamanho e passa do limite de um RPC', () => {
  expect(photoTimeoutMs(300_000)).toBe(75_000)
  expect(photoTimeoutMs(300_000)).toBeGreaterThan(RPC_TIMEOUT_MS)
  expect(photoTimeoutMs(15 * 1024 * 1024)).toBeGreaterThan(13 * 60_000)
  expect(photoTimeoutMs(100_000_000)).toBe(15 * 60_000)
})

it('cancelamento e estouro de tempo contam como falha de rede, também no formato que o supabase devolve', () => {
  expect(classifyFailure(new DOMException('x', 'AbortError'), true)).toBe('network')
  expect(classifyFailure(new DOMException('x', 'TimeoutError'), true)).toBe('network')
  expect(classifyFailure({ message: 'AbortError: This operation was aborted', code: '', status: 0 }, true)).toBe('network')
  expect(classifyFailure({ name: 'FunctionsFetchError', message: 'Failed to send a request to the Edge Function' }, true))
    .toBe('network')
})
