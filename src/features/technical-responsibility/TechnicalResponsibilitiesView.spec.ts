import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import View from './TechnicalResponsibilitiesView.vue'
const s = vi.hoisted(() => ({ failInsert: 1, inserted: [] as unknown[], titles: [] as string[] }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ edit: true }) }))
vi.mock('@/features/projects/storage', () => ({ documentStorage: { put: async (p: { title: string }) => { s.titles.push(p.title); return 'versao' } } }))
vi.mock('@/services/supabase', () => {
  const chain = (result: () => unknown): object => new Proxy({}, { get: (_, prop) => prop === 'then'
    ? (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok) : () => chain(result) })
  return { supabase: { from: (table: string) => ({
    select: () => chain(() => table === 'projects' ? { data: { name: 'Obra DEMONSTRATIVA', status: 'in_progress', archived_at: null }, error: null } : { data: [], error: null }),
    insert: (row: unknown) => chain(() => {
      if (s.failInsert) { s.failInsert--; return { data: null, error: { message: 'Failed to fetch' } } }
      s.inserted.push(row); return { data: null, error: null }
    }),
  }) } }
})
it('ZZA PDF enviado, gravação falha, troca de número: o título do documento fica com o número antigo', async () => {
  const view = mount(View, { props: { orgId: 'org', projectId: 'obra' }, attachTo: document.body })
  await flushPromises()
  await view.findAll('button').find((b) => /novo|nova|registrar|adicionar/i.test(b.text()))!.trigger('click')
  await flushPromises()
  const f = view.get('form')
  const inputs = f.findAll('input[type="text"], input:not([type])')
  await inputs[0]!.setValue('111')
  await inputs[1]!.setValue('Profissional DEMONSTRATIVO')
  const uf = f.find('[list], input[maxlength="2"], select')
  for (const sel of f.findAll('select')) if (sel.findAll('option').some((o) => o.element.value === 'SP')) await sel.setValue('SP')
  for (const box of f.findAll('input[type="checkbox"]').slice(0, 1)) await box.setValue(true)
  await f.get('input[type="date"]').setValue('2026-12-01')
  const file = f.get('input[type="file"]')
  Object.defineProperty(file.element, 'files', { value: [new File(['%PDF'], 'a.pdf', { type: 'application/pdf' })] })
  void uf
  await f.trigger('submit'); await flushPromises()
  expect(s.titles).toHaveLength(1)
  await inputs[0]!.setValue('222')
  await f.trigger('submit'); await flushPromises()
  expect(s.inserted).toHaveLength(1)
  expect(s.inserted[0]).toMatchObject({ number: '222', document_version_id: 'versao' })
  expect(s.titles).toEqual(['ART 111', 'ART 222'])
})
