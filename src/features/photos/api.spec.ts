import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'https://x.supabase.co' } }))
const node = vi.hoisted(() => vi.fn())
vi.mock('@/services/supabase', () => ({ supabase: { functions: { invoke }, auth: { getSession: vi.fn() },
  from: () => ({ select: () => ({ eq: () => ({ retry: () => ({ maybeSingle: node }) }) }) }) } }))

import { db } from '@/features/offline/db'
import { getNodeHiddenWork, photoStorage } from './api'

const failing = (status: number, body?: unknown) => ({ data: null, error: { context: new Response(body === undefined ? '<html>' : JSON.stringify(body), { status }) } })

it('abrir a foto com a função fora do ar não diz "Falha no envio"', async () => {
  invoke.mockResolvedValueOnce(failing(500))
  await expect(photoStorage.getSignedUrl('foto', 'display')).rejects.toMatchObject({ status: 500, message: 'Não foi possível abrir a foto (500).' })
})

it('abrir a foto: a mensagem do servidor continua valendo', async () => {
  invoke.mockResolvedValueOnce(failing(403, { message: 'Sem permissão para esta foto.' }))
  await expect(photoStorage.getSignedUrl('foto', 'display')).rejects.toMatchObject({ message: 'Sem permissão para esta foto.' })
})

it('marcação de serviço oculto: sem rede, vale a cópia da EAP guardada no aparelho para a mesma pessoa', async () => {
  const copy = { userId: 'user', orgId: 'org', projectId: 'obra' }
  node.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } })
  expect(await getNodeHiddenWork('n1', copy)).toBeNull()
  await db.cache.put({ key: 'user:wbs-tree:org:obra', user_id: 'user', saved_at: new Date().toISOString(),
    value: { list: [{ id: 'n1', is_hidden_work: true }, { id: 'n2', is_hidden_work: false }], project: null, byNode: [] } })
  expect(await getNodeHiddenWork('n1', copy)).toBe(true)
  expect(await getNodeHiddenWork('n2', copy)).toBe(false)
  expect(await getNodeHiddenWork('n1', { ...copy, userId: 'outra' })).toBeNull()
  node.mockResolvedValue({ data: { is_hidden_work: false }, error: null })
  expect(await getNodeHiddenWork('n1', copy)).toBe(false)
})
