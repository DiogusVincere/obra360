// Token vencido e renovação sem rede, com o cliente de verdade do supabase-js (só o fetch é simulado): o que o getSession()
// devolve nesse caso e o que a fila faz com o envio da câmera.
import 'fake-indexeddb/auto'
import { createClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from './db'
import { registerHandler, resetSyncForTests, setUserProvider, submit } from './sync'
import { setExpectedUser } from '@/services/pinnedUser'

const b64 = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
const jwt = (exp: number) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', exp, role: 'authenticated' })}.assinatura`
const user = { id: 'u1', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' }
const now = () => Math.floor(Date.now() / 1000)

const store = new Map<string, string>()
const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key) }
let network = false
const fetchMock = vi.fn(async () => {
  if (!network) throw new TypeError('Failed to fetch')
  return new Response(JSON.stringify({ access_token: jwt(now() + 3600), token_type: 'bearer', expires_in: 3600,
    expires_at: now() + 3600, refresh_token: 'r2', user }), { status: 200, headers: { 'content-type': 'application/json' } })
})
const client = () => createClient('http://127.0.0.1:54321', 'ci-placeholder', {
  auth: { storage, storageKey: 'sb-teste-auth', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: fetchMock as unknown as typeof fetch },
})

beforeEach(async () => {
  resetSyncForTests()
  network = false
  fetchMock.mockClear()
  store.clear()
  // Sessão guardada no aparelho, já vencida há um dia.
  store.set('sb-teste-auth', JSON.stringify({ access_token: jwt(now() - 86_400), token_type: 'bearer', expires_in: 3600,
    expires_at: now() - 86_400, refresh_token: 'r1', user }))
  await db.outbox.clear()
  await db.files.clear()
})
afterEach(() => { vi.restoreAllMocks(); resetSyncForTests() })

it('token vencido e sem rede, com o relógio de verdade: a foto está no aparelho em poucos segundos, sem esperar a renovação', async () => {
  // Aqui nada é adiantado: o supabase-js fica uns 30 s repetindo a renovação, e o submit não pode esperar isso.
  const supabase = client()
  const sent: string[] = []
  registerHandler('foto', async (_payload, op) => { sent.push(op.op_id) }, { ordered: false })
  setUserProvider(async () => (await supabase.auth.getSession()).data.session?.user.id ?? null)
  setExpectedUser('u1')
  const started = Date.now()
  expect(await submit({ type: 'foto', payload: {}, org_id: 'org', label: 'Foto DEMONSTRATIVA' })).toBe('queued')
  expect(Date.now() - started).toBeLessThan(6000)
  expect(await db.outbox.toArray()).toMatchObject([{ user_id: 'u1', status: 'pending' }])
  expect(sent).toEqual([])
  // Deixa a renovação em curso terminar sem ficar presa à rede fora.
  network = true
}, 15_000)

it('token vencido e renovação sem rede: getSession() vem sem sessão, a foto fica na fila e sai sozinha quando a renovação volta', async () => {
  // Com a rede fora, o supabase-js repete a renovação por uns 30 s antes de desistir. Em vez de esperar isso, cada falha
  // do fetch adianta o relógio (Date.now) em 31 s, como se a requisição tivesse ficado pendurada até o limite.
  const realNow = Date.now.bind(Date)
  let skew = 0
  vi.spyOn(Date, 'now').mockImplementation(() => realNow() + skew)
  fetchMock.mockImplementation(async () => {
    if (!network) { skew += 31_000; throw new TypeError('Failed to fetch') }
    return new Response(JSON.stringify({ access_token: jwt(now() + 3600), token_type: 'bearer', expires_in: 3600,
      expires_at: now() + 3600, refresh_token: 'r2', user }), { status: 200, headers: { 'content-type': 'application/json' } })
  })

  const supabase = client()
  expect((await supabase.auth.getSession()).data.session).toBeNull()
  expect(fetchMock).toHaveBeenCalled()

  const sent: string[] = []
  registerHandler('foto', async (_payload, op) => { sent.push(op.op_id) }, { ordered: false })
  setUserProvider(async () => (await supabase.auth.getSession()).data.session?.user.id ?? null)
  setExpectedUser('u1')

  // A pessoa tirou a foto: ela fica guardada, com o dono da aba, e nada é enviado.
  expect(await submit({ type: 'foto', payload: {}, org_id: 'org', label: 'Foto DEMONSTRATIVA' })).toBe('queued')
  expect(sent).toEqual([])
  expect(await db.outbox.toArray()).toMatchObject([{ user_id: 'u1', status: 'pending' }])

  // A renovação volta: o envio sai sem ninguém tocar em nada (nova tentativa agendada pela própria fila, 1 s depois).
  network = true
  // O supabase-js repete a mesma falha de renovação por 60 s (cooldown); passado esse tempo, a renovação sai.
  skew += 61_000
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 10_000, interval: 100 })
  await vi.waitFor(async () => expect(await db.outbox.count()).toBe(0))
}, 20_000)
