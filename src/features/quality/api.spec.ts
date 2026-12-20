import { beforeEach, expect, it, vi } from 'vitest'
import { NcConflict, updateNonconformity, type NcRow } from './api'

const h = vi.hoisted(() => ({ fresh: null as unknown, readError: null as unknown, rpc: vi.fn() }))
vi.mock('@/services/supabase', () => {
  const query: object = new Proxy({}, {
    get: (_, prop) => prop === 'single' ? async () => ({ data: h.fresh, error: h.readError }) : () => query,
  })
  return { supabase: { from: () => query, rpc: h.rpc } }
})

const opened = {
  id: 'nc', title: 'Fissura DEMONSTRATIVA', description: null, severity: 'medium', probable_cause: null,
  corrective_action: null, responsible_id: null, due_on: null, visible_to_client: false,
} as unknown as NcRow

beforeEach(() => { h.readError = null; h.rpc.mockReset(); h.rpc.mockResolvedValue({ error: null }) })

it('grava só o que a pessoa mudou: o que outra gravou em outro campo fica', async () => {
  h.fresh = { ...opened, probable_cause: 'Cura DEMONSTRATIVA' }
  await updateNonconformity(opened, { title: 'Fissura na laje', probable_cause: '' })
  expect(h.rpc).toHaveBeenCalledExactlyOnceWith('update_nonconformity',
    expect.objectContaining({ p_title: 'Fissura na laje', p_probable_cause: 'Cura DEMONSTRATIVA' }))
})

it('os dois mudaram o mesmo campo: avisa e não grava', async () => {
  h.fresh = { ...opened, corrective_action: 'Ação da outra pessoa' }
  await expect(updateNonconformity(opened, { corrective_action: 'Minha ação' })).rejects.toThrow('Ação da outra pessoa')
  await expect(updateNonconformity(opened, { corrective_action: 'Minha ação' })).rejects.toBeInstanceOf(NcConflict)
  expect(h.rpc).not.toHaveBeenCalled()
})

it('sem conseguir reler a NC, não grava', async () => {
  h.fresh = null
  h.readError = new Error('Failed to fetch')
  await expect(updateNonconformity(opened, { corrective_action: 'Refazer' })).rejects.toThrow('Failed to fetch')
  expect(h.rpc).not.toHaveBeenCalled()
})
