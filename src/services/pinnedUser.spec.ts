import { afterEach, describe, expect, it, vi } from 'vitest'
import { condemnTab, expectedUser, resetTabForTests, guardedFetch, jwtSub, pinUser, SESSION_CHANGED, setExpectedUser } from './pinnedUser'

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const jwt = (sub?: string) => `${b64({ alg: 'HS256' })}.${b64(sub ? { sub, role: 'authenticated' } : { role: 'anon' })}.sig`
const call = (fetcher: typeof fetch, token?: string) =>
  fetcher('https://x.test/rest/v1/rpc/y', { headers: token ? { Authorization: `Bearer ${token}`, apikey: 'k' } : { apikey: 'k' } })

afterEach(() => { pinUser(null); resetTabForTests() })

describe('jwtSub', () => {
  it('lê o sub; lixo vira null', () => {
    expect(jwtSub(jwt('u1'))).toBe('u1')
    expect(jwtSub(jwt())).toBeNull()
    expect(jwtSub('x')).toBeNull()
    // base64url sem padding (tamanho não múltiplo de 4)
    expect(jwtSub(`h.${btoa(JSON.stringify({ sub: 'u-12' })).replace(/=+$/, '')}.s`)).toBe('u-12')
    expect(jwtSub('a.%%%.c')).toBeNull()
  })
})

describe('guardedFetch', () => {
  it('sem operação em curso, tudo passa', async () => {
    const inner = vi.fn(async () => new Response('ok'))
    await call(guardedFetch(inner), jwt('u2'))
    expect(inner).toHaveBeenCalledOnce()
  })

  it('com a operação de A em curso, token de A passa', async () => {
    const inner = vi.fn(async () => new Response('ok'))
    pinUser('u1')
    await call(guardedFetch(inner), jwt('u1'))
    expect(inner).toHaveBeenCalledOnce()
  })

  it('com a operação de A em curso, token de B é abortado antes de sair', async () => {
    const inner = vi.fn(async () => new Response('ok'))
    pinUser('u1')
    await expect(call(guardedFetch(inner), jwt('u2'))).rejects.toMatchObject({ name: SESSION_CHANGED, status: 401 })
    expect(inner).not.toHaveBeenCalled()
  })

  it('sessão acabou (chave anônima no lugar do token): aborta', async () => {
    const inner = vi.fn(async () => new Response('ok'))
    pinUser('u1')
    await expect(call(guardedFetch(inner), jwt())).rejects.toMatchObject({ name: SESSION_CHANGED })
    expect(inner).not.toHaveBeenCalled()
  })

  it('requisição sem Authorization (renovação do token) passa', async () => {
    const inner = vi.fn(async () => new Response('ok'))
    pinUser('u1')
    await call(guardedFetch(inner))
    expect(inner).toHaveBeenCalledOnce()
  })

  it('aceita Headers e Request', async () => {
    const inner = vi.fn(async () => new Response('ok'))
    pinUser('u1')
    const g = guardedFetch(inner)
    await expect(g('https://x.test', { headers: new Headers({ authorization: `Bearer ${jwt('u2')}` }) })).rejects.toBeTruthy()
    await expect(g(new Request('https://x.test', { headers: { Authorization: `Bearer ${jwt('u2')}` } }))).rejects.toBeTruthy()
  })

  it('dono da aba: ação direta da tela de A com o token de B é abortada, mesmo sem envio em curso', async () => {
    const inner = vi.fn(async () => new Response('ok'))
    setExpectedUser('u1')
    await expect(call(guardedFetch(inner), jwt('u2'))).rejects.toMatchObject({ name: SESSION_CHANGED })
    await call(guardedFetch(inner), jwt('u1'))
    expect(inner).toHaveBeenCalledOnce()
  })

  it('o dono da operação em envio vale mais que o dono da aba', async () => {
    const inner = vi.fn(async () => new Response('ok'))
    setExpectedUser('u1')
    pinUser('u2')
    await call(guardedFetch(inner), jwt('u2'))
    await expect(call(guardedFetch(inner), jwt('u1'))).rejects.toBeTruthy()
  })

  it('aba condenada: o dono não é re-fixado (A -> sem sessão -> B)', async () => {
    setExpectedUser('u1')
    condemnTab()
    setExpectedUser('u2')
    expect(expectedUser()).toBe('u1')
    const inner = vi.fn(async () => new Response('ok'))
    await expect(call(guardedFetch(inner), jwt('u2'))).rejects.toMatchObject({ name: SESSION_CHANGED })
  })
})
