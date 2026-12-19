import { beforeEach, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => ({ row: {} as Record<string, unknown>, error: null as unknown, rpc: vi.fn(async () => ({ error: null })) }))
vi.mock('@/services/supabase', () => {
  const query = { select: () => query, eq: () => query, single: async () => ({ data: server.row, error: server.error }) }
  return { supabase: { from: () => query, rpc: server.rpc } }
})

import { updateNonconformity, type NcRow } from './api'

const opened = { id: 'nc', organization_id: 'org', title: 'NC DEMONSTRATIVA', description: 'Antiga', severity: 'medium',
  probable_cause: null, corrective_action: null, responsible_id: null, due_on: null, visible_to_client: false } as unknown as NcRow

beforeEach(() => {
  server.rpc.mockClear()
  server.error = null
  server.row = { ...opened, probable_cause: 'Causa da outra pessoa', responsible_id: 'outra' }
})

it('grava só o que a pessoa mudou e mantém o que outra gravou depois que a tela abriu', async () => {
  await updateNonconformity(opened, { description: null, probable_cause: null, corrective_action: 'Refazer DEMONSTRATIVO' })
  expect(server.rpc).toHaveBeenCalledExactlyOnceWith('update_nonconformity', expect.objectContaining({
    p_probable_cause: 'Causa da outra pessoa', p_responsible: 'outra',
    p_description: null, p_corrective_action: 'Refazer DEMONSTRATIVO',
  }))
})

it('sem conseguir reler a NC, não grava', async () => {
  server.error = new Error('Failed to fetch')
  await expect(updateNonconformity(opened, { corrective_action: 'Refazer' })).rejects.toThrow()
  expect(server.rpc).not.toHaveBeenCalled()
})
