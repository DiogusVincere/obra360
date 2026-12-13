import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { db } from './db'
import { cachedRead, cacheOwners, NoLocalCopyError } from './cache'
import { classifyFailure } from './errors'
import { guardedFetch, setExpectedUser } from '@/services/pinnedUser'
import { assertWritable, enterReadOnly, leaveReadOnly, probeRecovery, ReadOnlyError, readOnlyOffline, readStoredIdentity,
  resolveReadOnlyStartup, READ_ONLY_MAX_AGE_MS, claimRecoveryReload, recentRecoveryReload, clockIncoherent, lockWrites, unlockWrites, tokenIsFresh, writesBlocked, readOnlyExpired, type FrozenIdentity } from './readOnlyMode'
import { registerHandler, resetSyncForTests, setUserProvider, submit, flush, enqueue, retry, discard } from './sync'
import ReadOnlyBanner from './ReadOnlyBanner.vue'
import { READ_ONLY_BANNER } from './readOnlyTexts'
import PhotoButton from '@/features/photos/PhotoButton.vue'
import { authGuard } from '@/features/auth/guard'
import { bindNextEmail, consumeNext } from '@/features/auth/next'

vi.mock('@/features/photos/useCapture', async () => {
  const { ref } = await import('vue')
  return { useCapture: () => ({ working: ref(false), capture: async () => null }) }
})

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const EXP = 1_000_000
const jwt = (uid: string, exp = EXP) => `h.${btoa(JSON.stringify({ sub: uid, exp, iat: exp - 3600 }))}.s`
const raw = (uid = A, extra: Record<string, unknown> = {}) => JSON.stringify({ user: { id: uid, email: 'a@x.com' }, access_token: jwt(uid), refresh_token: 'r', expires_at: EXP, ...extra })
const stored = (uid = A): FrozenIdentity => ({ uid, email: 'a@x.com', expiresAtMs: EXP * 1000, iatMs: (EXP - 3600) * 1000 })
const base = { sessionUid: null, stored: stored(), networkDown: true, cacheOwners: async () => [A], now: EXP * 1000 + 60_000 }

beforeEach(() => { leaveReadOnly(); unlockWrites(); sessionStorage.clear() })
afterEach(() => leaveReadOnly())

describe('readStoredIdentity', () => {
  it('lê o dono da sessão guardada', () => {
    expect(readStoredIdentity(raw())).toEqual(stored())
  })
  it('recusa sessão adulterada ou incompleta (sem tokens, sub diferente, sem expires_at)', () => {
    expect(readStoredIdentity(JSON.stringify({ user: { id: A } }))).toBeNull()
    expect(readStoredIdentity(raw(A, { access_token: jwt(B) }))).toBeNull()
    expect(readStoredIdentity(raw(A, { refresh_token: '' }))).toBeNull()
    expect(readStoredIdentity(raw(A, { expires_at: 'x' }))).toBeNull()
    // expires_at editado para o futuro diverge do exp do JWT: recusa
    expect(readStoredIdentity(raw(A, { expires_at: EXP + 86400 }))).toBeNull()
  })
  it.each([null, '', 'nao-json', '{}', JSON.stringify({ user: { id: 'x' } }), JSON.stringify({ user: { id: 7 } })])(
    'recusa %s', (raw) => expect(readStoredIdentity(raw)).toBeNull())
})

describe('resolveReadOnlyStartup (segurança do aparelho compartilhado)', () => {
  it('sessão vencida + sem rede + cache do mesmo dono: modo só leitura', async () => {
    expect(await resolveReadOnlyStartup(base)).toEqual(stored())
  })
  it('sem sessão guardada (logout explícito): nunca mostra cache', async () => {
    expect(await resolveReadOnlyStartup({ ...base, stored: null })).toBeNull()
  })
  it('cache de outro uid: recusa', async () => {
    expect(await resolveReadOnlyStartup({ ...base, cacheOwners: async () => [B] })).toBeNull()
  })
  it('cache misto (dele e de outra conta): recusa', async () => {
    expect(await resolveReadOnlyStartup({ ...base, cacheOwners: async () => [A, B] })).toBeNull()
  })
  it('passou de 7 dias do vencimento: não abre mais', async () => {
    expect(await resolveReadOnlyStartup({ ...base, now: EXP * 1000 + READ_ONLY_MAX_AGE_MS - 1 })).toEqual(stored())
    expect(await resolveReadOnlyStartup({ ...base, now: EXP * 1000 + READ_ONLY_MAX_AGE_MS + 1 })).toBeNull()
  })
  it('relógio antes do iat do JWT: incoerente, recusa', async () => {
    expect(await resolveReadOnlyStartup({ ...base, now: (EXP - 7200) * 1000 })).toBeNull()
    expect(clockIncoherent(stored(), (EXP - 7200) * 1000)).toBe(true)
  })
  it('registro sem dono no cache: recusa', async () => {
    expect(await resolveReadOnlyStartup({ ...base, cacheOwners: async () => [A, ''] })).toBeNull()
  })
  it('cache vazio ou ilegível: recusa', async () => {
    expect(await resolveReadOnlyStartup({ ...base, cacheOwners: async () => [] })).toBeNull()
    expect(await resolveReadOnlyStartup({ ...base, cacheOwners: async () => { throw new Error('idb') } })).toBeNull()
  })
  it('com rede e login vencido (401/403) nunca cai na cópia', async () => {
    expect(await resolveReadOnlyStartup({ ...base, networkDown: false })).toBeNull()
  })
  it('sessão válida: modo normal', async () => {
    expect(await resolveReadOnlyStartup({ ...base, sessionUid: A })).toBeNull()
  })
  it('cacheOwners lê os donos reais do IndexedDB', async () => {
    await db.cache.clear()
    await db.cache.bulkPut([
      { key: `${A}:x`, user_id: A, value: 1, saved_at: new Date().toISOString() },
      { key: `${B}:x`, user_id: B, value: 1, saved_at: new Date().toISOString() },
    ])
    expect((await cacheOwners()).sort()).toEqual([A, B])
    expect(await resolveReadOnlyStartup({ ...base, cacheOwners })).toBeNull()
    await db.cache.where('user_id').equals(B).delete()
    await db.cache.add({ key: 'orfao', value: 1, saved_at: new Date().toISOString() } as never)
    expect(await cacheOwners()).toContain('')
    expect(await resolveReadOnlyStartup({ ...base, cacheOwners })).toBeNull()
    await db.cache.delete('orfao')
    expect(await resolveReadOnlyStartup({ ...base, cacheOwners })).toEqual(stored())
    await db.cache.clear()
  })
})

describe('probeRecovery (rede de volta)', () => {
  it('mesmo usuário renovado: recuperou', async () => {
    expect(await probeRecovery(A, async () => ({ uid: A, networkError: false }))).toBe('recovered')
  })
  it('ainda sem rede: continua em leitura', async () => {
    expect(await probeRecovery(A, async () => ({ uid: null, networkError: true }))).toBe('offline')
  })
  it('refresh recusado com rede: /entrar', async () => {
    expect(await probeRecovery(A, async () => ({ uid: null, networkError: false }))).toBe('login')
  })
  it('outra conta: troca', async () => {
    expect(await probeRecovery(A, async () => ({ uid: B, networkError: false }))).toBe('switched')
  })
})

describe('flag readOnlyOffline', () => {
  it('liga e desliga, e barra a gravação', () => {
    expect(readOnlyOffline.value).toBe(false)
    expect(() => assertWritable()).not.toThrow()
    enterReadOnly(stored())
    expect(readOnlyOffline.value).toBe(true)
    expect(() => assertWritable()).toThrow(ReadOnlyError)
    leaveReadOnly()
    expect(readOnlyOffline.value).toBe(false)
  })
})

describe('fila em modo só leitura', () => {
  beforeEach(async () => { resetSyncForTests(); await db.outbox.clear(); setUserProvider(async () => A) })

  it('não grava, não envia e não apaga o que já estava pendente', async () => {
    let sent = 0
    registerHandler('t', async () => { sent++; throw { code: '', message: 'TypeError: Failed to fetch' } })
    expect(await submit({ type: 't', payload: {}, org_id: 'o', label: 'antes' })).toBe('queued')
    const before = (await db.outbox.toArray()).map((o) => o.op_id)
    const attempts = sent
    enterReadOnly(stored())
    await expect(submit({ type: 't', payload: {}, org_id: 'o', label: 'depois' })).rejects.toBeInstanceOf(ReadOnlyError)
    await expect(enqueue({ type: 't', payload: {}, org_id: 'o', label: 'x' }, A)).rejects.toBeInstanceOf(ReadOnlyError)
    await flush({ force: true })
    expect(sent).toBe(attempts)
    expect((await db.outbox.toArray()).map((o) => o.op_id)).toEqual(before)
  })

  it('ao sair do modo a fila é solta', async () => {
    let sent = 0
    let fail = true
    registerHandler('t', async () => { sent++; if (fail) throw { code: '', message: 'TypeError: Failed to fetch' } })
    await submit({ type: 't', payload: {}, org_id: 'o', label: 'a' })
    enterReadOnly(stored())
    leaveReadOnly()
    fail = false
    await flush({ force: true })
    expect(await db.outbox.count()).toBe(0)
    expect(sent).toBeGreaterThan(1)
  })
})

describe('guard do router em modo só leitura', () => {
  const to = (path: string, meta: Record<string, unknown> = {}) => ({ path, meta })
  it('com o dono da cópia a navegação segue; sem usuário vai a /entrar limpo', () => {
    expect(authGuard(to('/org/1/obras/2/eap'), { id: A }, true)).toBe(true)
    expect(authGuard(to('/org/1/obras/2/eap?token=segredo'), null, false)).toEqual({ path: '/entrar' })
    expect(JSON.stringify(sessionStorage)).not.toContain('segredo')
    bindNextEmail('a@x.com')
    expect(consumeNext('a@x.com')).toBe('/org/1/obras/2/eap')
  })
  it('rotas públicas sempre passam; a plataforma e o portal voltam ao início', () => {
    expect(authGuard(to('/portal/obras', { portal: true }), { id: A }, true)).toEqual({ path: '/' })
    expect(authGuard(to('/portal/obras', { portal: true }), { id: A }, false)).toBe(true)
    expect(authGuard(to('/entrar', { public: true }), null, false)).toBe(true)
    expect(authGuard(to('/dev', { platform: true }), { id: A }, true)).toEqual({ path: '/' })
    expect(authGuard(to('/dev', { platform: true }), { id: A }, false)).toBe(true)
  })
})

describe('interface em modo só leitura', () => {
  it('faixa com role=status e o texto da decisão, só dentro do modo', () => {
    const w = mount(ReadOnlyBanner)
    expect(w.find('[role="status"]').exists()).toBe(false)
    enterReadOnly(stored())
    return w.vm.$nextTick().then(() => {
      const bar = w.find('[role="status"]')
      expect(bar.text()).toContain(READ_ONLY_BANNER)
      expect(bar.text()).toContain('Sem conexão e com o login vencido. Você está vendo a cópia deste aparelho, só para leitura.')
    })
  })
  it('botão Foto fica desabilitado com o motivo', async () => {
    const w = mount(PhotoButton, { props: { orgId: 'o', projectId: 'p', nodeId: 'n', nodeName: 'Alvenaria' } })
    expect(w.get('button').attributes('disabled')).toBeUndefined()
    enterReadOnly(stored())
    await w.vm.$nextTick()
    expect(w.get('button').attributes('disabled')).toBeDefined()
    expect(w.get('button').attributes('title')).toContain('Somente leitura')
  })
})

describe('barreiras de gravação em modo só leitura', () => {
  it('guardedFetch só deixa passar GET/HEAD e a renovação do token', async () => {
    const calls: string[] = []
    const f = guardedFetch((async (input: RequestInfo | URL, init?: RequestInit) => { calls.push(`${init?.method ?? 'GET'} ${String(input)}`); return new Response('{}') }) as typeof fetch, 'http://x')
    enterReadOnly(stored())
    await expect(f('http://x/rest/v1/t', { method: 'POST' })).rejects.toThrow('Failed to fetch')
    await expect(f('http://x/rest/v1/t', { method: 'PATCH' })).rejects.toThrow()
    await f('http://x/rest/v1/t'); await f('http://x/rest/v1/t', { method: 'HEAD' })
    await f('http://x/auth/v1/token?grant_type=refresh_token', { method: 'POST' })
    // Endpoint de token de outra origem não conta como renovação: continua bloqueado.
    await expect(f('http://outro/auth/v1/token', { method: 'POST' })).rejects.toThrow('Failed to fetch')
    expect(calls).toHaveLength(3)
    leaveReadOnly()
    await f('http://x/rest/v1/t', { method: 'POST' })
    expect(calls).toHaveLength(4)
  })
  it('a renovação do token passa pelo guard mesmo com dono esperado (o Authorization é a chave pública)', async () => {
    const f = guardedFetch((async () => new Response('{}')) as typeof fetch, 'http://x')
    setExpectedUser(A)
    const anon = `h.${btoa(JSON.stringify({ role: 'anon' }))}.s`
    await f('http://x/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { Authorization: `Bearer ${anon}` } })
    await expect(f('http://x/rest/v1/t', { headers: { Authorization: `Bearer ${anon}` } })).rejects.toThrow()
    setExpectedUser(null)
  })
  it('cachedRead em modo só leitura lê a cópia sem chamar a rede e diz quando não há cópia', async () => {
    await db.cache.clear()
    await cachedRead('k', A, async () => 1)
    enterReadOnly(stored())
    let called = false
    const hit = await cachedRead('k', A, async () => { called = true; return 2 })
    expect(hit).toMatchObject({ value: 1, fromCache: true })
    expect(called).toBe(false)
    const miss = await cachedRead('outra', A, async () => 3).catch((e: unknown) => e)
    expect(miss).toBeInstanceOf(NoLocalCopyError)
    expect(classifyFailure(miss)).toBe('network')
    expect((miss as Error).message).toContain('Sem cópia')
    leaveReadOnly()
    await db.cache.clear()
  })
  it('recarregamento de recuperação: no máximo um por janela', () => {
    const st = window.sessionStorage
    st.clear()
    expect(recentRecoveryReload(st, 1000)).toBe(false)
    expect(claimRecoveryReload(st, 1000)).toBe(true)
    expect(claimRecoveryReload(st, 2000)).toBe(false)
    expect(recentRecoveryReload(st, 2000)).toBe(true)
    expect(claimRecoveryReload(st, 1000 + 3 * 60_000)).toBe(true)
  })
  it('faixa mostra de quem é a cópia', async () => {
    enterReadOnly(stored())
    const w = mount(ReadOnlyBanner)
    expect(w.text()).toContain('Cópia de a@x.com')
  })
})

describe('trava de gravação sem modo só leitura e demais barreiras', () => {
  it('JWT vencido sem refresh confirmado bloqueia gravação, fila e retry/discard; token novo solta', async () => {
    const old = jwt(A, Math.floor(Date.now() / 1000) - 60)
    const fresh = jwt(A, Math.floor(Date.now() / 1000) + 3600)
    expect(tokenIsFresh(old)).toBe(false)
    expect(tokenIsFresh(fresh)).toBe(true)
    expect(tokenIsFresh(null)).toBe(false)
    resetSyncForTests(); setUserProvider(async () => A)
    lockWrites()
    expect(writesBlocked.value).toBe(true)
    await expect(submit({ type: 't', payload: {}, org_id: 'o', label: 'x' })).rejects.toBeInstanceOf(ReadOnlyError)
    await expect(retry('x')).rejects.toBeInstanceOf(ReadOnlyError)
    await expect(discard('x')).rejects.toBeInstanceOf(ReadOnlyError)
    unlockWrites()
    expect(writesBlocked.value).toBe(false)
  })
  it('prazo de 7 dias e relógio incoerente expiram a cópia aberta', () => {
    expect(readOnlyExpired(stored(), EXP * 1000 + READ_ONLY_MAX_AGE_MS - 1)).toBe(false)
    expect(readOnlyExpired(stored(), EXP * 1000 + READ_ONLY_MAX_AGE_MS + 1)).toBe(true)
    expect(readOnlyExpired(stored(), (EXP - 7200) * 1000)).toBe(true)
  })
  it('cachedRead recusa dono diferente da identidade congelada e linha de outro uid', async () => {
    await db.cache.clear()
    await db.cache.put({ key: `${A}:k`, user_id: B, value: 1, saved_at: new Date().toISOString() })
    enterReadOnly(stored())
    await expect(cachedRead('k', B, async () => 1)).rejects.toBeInstanceOf(NoLocalCopyError)
    await expect(cachedRead('k', A, async () => 1)).rejects.toBeInstanceOf(NoLocalCopyError)
    leaveReadOnly()
    await db.cache.clear()
  })
  it('sem sessionStorage a recuperação conclui sem o marcador', () => {
    const broken = { getItem() { throw new Error('x') }, setItem() { throw new Error('x') } } as unknown as Storage
    expect(claimRecoveryReload(broken)).toBe(true)
    expect(recentRecoveryReload(broken)).toBe(false)
  })
})
