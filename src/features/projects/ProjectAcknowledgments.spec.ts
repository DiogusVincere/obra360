import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import ProjectAcknowledgments from './ProjectAcknowledgments.vue'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/services/supabase', () => ({ supabase: { rpc } }))

it('lista a ciência com o horário de Brasília e distingue itens sem ciência', async () => {
  const acknowledgedAt = '2026-12-11T02:04:00Z'
  const recordHash = 'a'.repeat(64)
  const contentHash = 'b'.repeat(64)
  const publishedAt = '2026-12-09T17:00:00Z'
  rpc.mockResolvedValue({
    data: [
      {
        target_id: 'aviso', target_type: 'project_update', title: 'Aviso DEMONSTRATIVO',
        published_at: publishedAt, acknowledgment_id: 'ciencia', signer_name: 'Pessoa DEMONSTRATIVA', signer_id: 'conta-demonstrativa',
        acknowledged_at: acknowledgedAt, record_hash: recordHash, content_hash: contentHash,
      },
      {
        target_id: 'relatorio', target_type: 'report_snapshot', title: 'Relatório DEMONSTRATIVO',
        published_at: publishedAt, acknowledgment_id: null,
      },
    ],
    error: null,
  })

  const view = mount(ProjectAcknowledgments, { props: { orgId: 'empresa', projectId: 'obra' } })
  await flushPromises()

  expect(rpc).toHaveBeenCalledWith('list_project_acknowledgments', {
    p_org: 'empresa', p_project: 'obra', p_limit: 50, p_offset: 0,
  })
  const entry = view.get('ul[aria-label="Registros de ciência"] li')
  expect(entry.get('strong').text()).toBe('Pessoa DEMONSTRATIVA')
  expect(entry.get('time').attributes('datetime')).toBe(acknowledgedAt)
  expect(entry.get('time').text()).toBe('10/12/2026 23:04')
  expect(entry.findAll('code').map((node) => node.text())).toEqual(['conta-demonstrativa', recordHash, contentHash])
  expect(view.text()).toContain('Nenhuma ciência registrada.')
  view.unmount()
})
