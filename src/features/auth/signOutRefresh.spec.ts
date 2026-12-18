// Contrato com o supabase-js: "Sair" só apaga a sessão guardada; é a biblioteca que descarta a renovação que ainda estava
// em curso (nesta ou em outra aba). Se uma versão nova deixar de fazer isso, quem saiu voltaria a entrar.
import { expect, it, vi } from 'vitest'
import { createClient } from '@supabase/supabase-js'

const KEY = 'sb-contrato-auth-token'
const saved = (token: string, expiresAt: number) => ({ user: { id: 'a' }, access_token: token, refresh_token: `r-${token}`,
  token_type: 'bearer', expires_in: 3600, expires_at: expiresAt })

it('renovação que responde depois de a sessão ser apagada não grava a sessão de novo', async () => {
  const now = Math.floor(Date.now() / 1000)
  localStorage.setItem(KEY, JSON.stringify(saved('velho', now - 60)))
  let answer!: (response: Response) => void
  const fetch = vi.fn(() => new Promise<Response>((resolve) => { answer = resolve }))
  const client = createClient('http://127.0.0.1:54321', 'anon', { global: { fetch: fetch as never },
    auth: { storageKey: KEY, autoRefreshToken: false, detectSessionInUrl: false } })
  const reading = client.auth.getSession()
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  localStorage.removeItem(KEY)
  answer(new Response(JSON.stringify(saved('novo', now + 3600)), { status: 200, headers: { 'content-type': 'application/json' } }))
  expect((await reading).data.session).toBeNull()
  expect(localStorage.getItem(KEY)).toBeNull()
})
