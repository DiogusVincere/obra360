import { beforeEach, describe, expect, it, vi } from 'vitest'
import { workspaceAccess } from './access'

const { getSession, from, query } = vi.hoisted(() => ({
  getSession: vi.fn(),
  from: vi.fn(),
  query: { select: vi.fn(), eq: vi.fn(), retry: vi.fn(), abortSignal: vi.fn(), maybeSingle: vi.fn() },
}))
vi.mock('@/services/supabase', () => ({ supabase: { auth: { getSession }, from } }))

describe('workspaceAccess', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    getSession.mockResolvedValue({ data: { session: { user: { id: 'profile-id' } } }, error: null })
    from.mockReturnValue(query)
    query.select.mockReturnValue(query)
    query.eq.mockReturnValue(query)
    query.retry.mockReturnValue(query)
    query.abortSignal.mockReturnValue(query)
  })

  it('encerra a consulta sem usuário autenticado', async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null })
    await expect(workspaceAccess('org-id')).resolves.toEqual({ staff: false, edit: false, manageUsers: false })
    expect(from).not.toHaveBeenCalled()
  })

  it('exige organização visível e associação ativa do próprio usuário', async () => {
    query.maybeSingle.mockResolvedValue({ data: null })
    await expect(workspaceAccess('org-id')).resolves.toEqual({ staff: false, edit: false, manageUsers: false })
    expect(from).toHaveBeenCalledWith('organization_members')
    expect(query.select).toHaveBeenCalledWith(expect.stringContaining('organizations!inner'))
    expect(query.eq.mock.calls).toEqual([['organization_id', 'org-id'], ['profile_id', 'profile-id'], ['status', 'active']])
    // Sem rede, falha na hora (sem as novas tentativas do supabase-js) para a tela cair na cópia do aparelho.
    expect(query.retry).toHaveBeenCalledWith(false)
  })

  it.each([
    { role: 'admin', flag: false, staff: true, edit: true, manageUsers: true },
    { role: 'engineer', flag: true, staff: true, edit: true, manageUsers: true },
    { role: 'engineer', flag: false, staff: true, edit: true, manageUsers: false },
    { role: 'collaborator', flag: false, staff: true, edit: false, manageUsers: false },
    { role: 'client', flag: false, staff: false, edit: false, manageUsers: false },
  ])('aplica as permissões de $role com can_manage_users=$flag', async ({ role, flag, ...permissions }) => {
    query.maybeSingle.mockResolvedValue({ data: { role, can_manage_users: flag } })
    await expect(workspaceAccess('org-id')).resolves.toEqual(permissions)
  })

  it('propaga o erro da consulta para a tela', async () => {
    const error = new Error('Consulta indisponível')
    query.maybeSingle.mockResolvedValue({ data: null, error })
    await expect(workspaceAccess('org-id')).rejects.toBe(error)
  })
})
