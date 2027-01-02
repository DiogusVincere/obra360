import { expect, it, vi } from 'vitest'
import { classifyFailure } from '@/features/offline/errors'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/services/supabase', () => ({ supabase: { rpc } }))

import { saveDraft, type DraftInput } from './api'

const draft: DraftInput = {
  id: 'rdo', date: '2026-11-03', orgId: 'org', projectId: 'obra', revision: 1,
  morning: 'sun', afternoon: 'sun', workableMorning: true, workableAfternoon: true,
  morningNote: '', afternoonNote: '', noActivity: true, workforce: [],
}

it.each([[502], [503], [429]])('erro do gateway (HTTP %i) chega à fila como falha passageira, não como recusa', async (status) => {
  rpc.mockResolvedValueOnce({ data: null, error: { code: '', message: 'Bad Gateway' }, status })
  const error = await saveDraft(draft, 'op').catch((e: unknown) => e)
  expect(error).toMatchObject({ status })
  expect(classifyFailure(error, true)).toBe('network')
})

it('recusa do banco continua recusa definitiva', async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'RDO fechado' }, status: 403 })
  expect(classifyFailure(await saveDraft(draft, 'op').catch((e: unknown) => e), true)).toBe('rejected')
})
