import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { workspaceAccess } from '@/features/projects/access'
import ProjectAuditView from './ProjectAuditView.vue'

vi.mock('@/features/projects/access', () => ({ workspaceAccess: vi.fn() }))
vi.mock('@/services/supabase', () => ({ supabase: {} }))

afterEach(() => { vi.useRealTimers() })

it('servidor que não responde: depois de 15 s mostra o erro e "Tentar de novo" volta a carregar', async () => {
  vi.useFakeTimers()
  vi.mocked(workspaceAccess).mockReturnValue(new Promise(() => {}))
  const view = mount(ProjectAuditView, { props: { orgId: 'o', projectId: 'p' }, global: { stubs: { RouterLink: true } } })
  await vi.advanceTimersByTimeAsync(14_000)
  expect(view.text()).not.toContain('O servidor não respondeu')
  await vi.advanceTimersByTimeAsync(1_000)
  await flushPromises()
  expect(view.text()).toContain('O servidor não respondeu')
  await view.findAll('button').find((b) => /tentar/i.test(b.text()))!.trigger('click')
  expect(workspaceAccess).toHaveBeenCalledTimes(2)
  expect(view.text()).not.toContain('O servidor não respondeu')
  view.unmount()
})
