import { expect, it, vi } from 'vitest'
import { findJustCreatedOrganization } from './api'

const rows = vi.hoisted(() => ({ data: [] as unknown[] }))
vi.mock('@/services/supabase', () => {
  const chain: object = new Proxy({}, { get: (_, prop) => prop === 'then'
    ? (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows.data, error: null }).then(ok) : () => chain })
  return { supabase: { from: () => chain } }
})

const member = (id: string, name: string) => ({ organization_id: id, organizations: { name } })

it('empresa criada há pouco com o mesmo nome (já existia antes do envio) não vale como "acabou de criar"', async () => {
  rows.data = [member('org-anterior', 'Construtora DEMONSTRATIVO')]
  expect(await findJustCreatedOrganization('user', ['Construtora DEMONSTRATIVO'], new Date().toISOString(), ['org-anterior'])).toBeNull()
  // Sem a lista de conhecidas, a mesma linha seria aceita (comportamento anterior).
  expect(await findJustCreatedOrganization('user', ['Construtora DEMONSTRATIVO'], new Date().toISOString())).toEqual({
    id: 'org-anterior', name: 'Construtora DEMONSTRATIVO' })
})

it('entre a anterior e a nova, de mesmo nome, acha só a nova', async () => {
  rows.data = [member('org-anterior', 'Construtora DEMONSTRATIVO'), member('org-nova', 'Construtora DEMONSTRATIVO')]
  expect(await findJustCreatedOrganization('user', ['Construtora DEMONSTRATIVO'], new Date().toISOString(), ['org-anterior'])).toEqual({
    id: 'org-nova', name: 'Construtora DEMONSTRATIVO' })
})
