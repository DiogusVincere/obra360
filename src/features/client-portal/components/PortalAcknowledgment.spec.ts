import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { reportStorage } from '@/features/reports/api'
import PortalAcknowledgment from './PortalAcknowledgment.vue'

const report = { id: 'relatorio', kind: 'photo', period_start: '2026-12-01', period_end: '2026-12-07',
  content_hash: 'hash', content_version: '1', can_acknowledge: true, acknowledged_at: null }
vi.mock('@/services/supabase', () => ({ supabase: { rpc: async () => ({ data: [report], error: null }) } }))
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'cliente' } }) }))

it('"Carregar PDF" mantém o foco e ignora novo clique enquanto carrega', async () => {
  let fail!: (error: Error) => void
  const signedUrl = vi.spyOn(reportStorage, 'signedUrl').mockReturnValue(new Promise((_, reject) => { fail = reject }))
  const view = mount(PortalAcknowledgment, { props: { projectId: 'obra' }, attachTo: document.body })
  await flushPromises()
  const button = view.get('button')
  button.element.focus()
  await button.trigger('click')
  expect(button.text()).toBe('Carregando PDF…')
  expect(button.attributes('aria-disabled')).toBe('true')
  expect(button.attributes('disabled')).toBeUndefined()
  expect(document.activeElement).toBe(button.element)
  await button.trigger('click')
  expect(signedUrl).toHaveBeenCalledOnce()

  fail(new Error('falha DEMONSTRATIVA'))
  await flushPromises()
  expect(button.attributes('aria-disabled')).toBe('false')
  expect(view.get('[role="alert"]').text()).toBe('Não foi possível abrir o relatório.')
  view.unmount()
})
