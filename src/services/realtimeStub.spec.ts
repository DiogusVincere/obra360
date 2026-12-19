import { createClient } from '@supabase/supabase-js'
import { afterEach, expect, it, vi } from 'vitest'
import source from '../../node_modules/@supabase/supabase-js/dist/index.mjs?raw'
import * as stub from './realtimeStub'

afterEach(() => vi.restoreAllMocks())

// O supabase-js engole o erro de um método que falta (os avisos de sessão rodam em segundo plano): confere no código dele.
it('o substituto tem tudo o que o supabase-js instalado importa e chama do Realtime', () => {
  const imported = [...source.matchAll(/import\s*\{([^}]+)\}\s*from\s*["']@supabase\/realtime-js["']/g)]
    .flatMap((m) => m[1]!.split(',').map((name) => name.trim().split(/\s+as\s+/)[0]!).filter(Boolean))
  const used = [...new Set([...source.matchAll(/\.realtime\??\.(\w+)/g)].map((m) => m[1]!))]
  // Se o formato do arquivo mudar e a busca não achar nada, o teste não pode passar calado.
  expect(imported).toContain('RealtimeClient')
  expect(used).toContain('setAuth')
  expect(imported.filter((name) => !(name in stub))).toEqual([])
  expect(used.filter((name) => !(name in stub.RealtimeClient.prototype))).toEqual([])
})

it('entrar e renovar a sessão funcionam com o substituto, que recebe cada token novo', async () => {
  const setAuth = vi.spyOn(stub.RealtimeClient.prototype, 'setAuth')
  const user = { id: '11111111-1111-4111-8111-111111111111', email: 'a@x.com', aud: 'authenticated' }
  let issued = 0
  const token = () => {
    const part = (value: object) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const now = Math.floor(Date.now() / 1000)
    return `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, iat: now, exp: now + 3600, n: ++issued })}.${part({})}`
  }
  const fetchMock = vi.fn(async () => new Response(
    JSON.stringify({ access_token: token(), refresh_token: `r${issued}`, token_type: 'bearer', expires_in: 3600, user }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }))
  const client = createClient('http://127.0.0.1:54321', 'chave-publica', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: fetchMock },
  })
  // O alias vale: é o substituto, não o pacote real.
  expect(client.realtime).toBeInstanceOf(stub.RealtimeClient)

  const entered = await client.auth.verifyOtp({ email: user.email, token: '123456', type: 'email' })
  expect(entered.error).toBeNull()
  await vi.waitFor(() => expect(setAuth).toHaveBeenLastCalledWith(entered.data.session!.access_token))

  const renewed = await client.auth.refreshSession()
  expect(renewed.error).toBeNull()
  expect(renewed.data.session!.access_token).not.toBe(entered.data.session!.access_token)
  await vi.waitFor(() => expect(setAuth).toHaveBeenLastCalledWith(renewed.data.session!.access_token))
  expect(client.getChannels()).toEqual([])
})
