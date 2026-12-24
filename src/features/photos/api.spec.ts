import { expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'https://x.supabase.co' } }))
vi.mock('@/services/supabase', () => ({ supabase: { functions: { invoke }, auth: { getSession: vi.fn() } } }))

import { photoStorage } from './api'

const failing = (status: number, body?: unknown) => ({ data: null, error: { context: new Response(body === undefined ? '<html>' : JSON.stringify(body), { status }) } })

it('abrir a foto com a função fora do ar não diz "Falha no envio"', async () => {
  invoke.mockResolvedValueOnce(failing(500))
  await expect(photoStorage.getSignedUrl('foto', 'display')).rejects.toMatchObject({ status: 500, message: 'Não foi possível abrir a foto (500).' })
})

it('abrir a foto: a mensagem do servidor continua valendo', async () => {
  invoke.mockResolvedValueOnce(failing(403, { message: 'Sem permissão para esta foto.' }))
  await expect(photoStorage.getSignedUrl('foto', 'display')).rejects.toMatchObject({ message: 'Sem permissão para esta foto.' })
})
