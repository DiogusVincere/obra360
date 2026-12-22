import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import View from './TechnicalResponsibilitiesView.vue'

type Put = { title?: string; documentId?: string }
const s = vi.hoisted(() => ({ failSave: 1, saved: [] as unknown[], puts: [] as Put[], rows: [] as unknown[] }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ edit: true }) }))
// Cada envio devolve uma versão diferente: o teste confere qual delas foi vinculada.
vi.mock('@/features/projects/storage', () => ({ documentStorage: { put: async (p: Put) => { s.puts.push(p); return `versao-${s.puts.length}` } } }))
vi.mock('@/services/supabase', () => {
  const chain = (result: () => unknown): object => new Proxy({}, { get: (_, prop) => prop === 'then'
    ? (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok) : () => chain(result) })
  const save = (row: unknown) => chain(() => {
    if (s.failSave) { s.failSave--; return { data: null, error: { message: 'Failed to fetch' } } }
    s.saved.push(row); return { data: null, error: null }
  })
  const read = (table: string) => {
    if (table === 'projects') return { data: { name: 'Obra DEMONSTRATIVA', status: 'in_progress', archived_at: null }, error: null }
    if (table === 'technical_responsibilities') return { data: s.rows, error: null }
    if (table === 'document_versions') return { data: { document_id: 'doc-1', documents: { archived_at: null, visible_to_client: false } }, error: null }
    return { data: [], error: null }
  }
  return { supabase: { from: (table: string) => ({ select: () => chain(() => read(table)), insert: save, update: save }) } }
})

beforeEach(() => { s.failSave = 1; s.saved = []; s.puts = []; s.rows = [] })

const row = {
  id: 'r1', type: 'ART', council: 'CREA', number: '111', professional_name: 'Profissional DEMONSTRATIVO', uf: 'SP',
  registered_on: '2026-12-01', closed_on: null, status: 'active', activities: ['execution'], parent_id: null, document_version_id: 'versao-0',
}

async function openForm(label: RegExp) {
  const view = mount(View, { props: { orgId: 'org', projectId: 'obra' }, attachTo: document.body })
  await flushPromises()
  await view.findAll('button').find((b) => label.test(b.text()))!.trigger('click')
  await flushPromises()
  return view
}
async function attachPdf(view: ReturnType<typeof mount>) {
  const file = view.get('input[type="file"]')
  Object.defineProperty(file.element, 'files', { value: [new File(['%PDF'], 'a.pdf', { type: 'application/pdf' })], configurable: true })
}

it('PDF enviado, gravação falha, troca de número: o PDF vai de novo com o título novo e a versão nova é a vinculada', async () => {
  const view = await openForm(/novo registro/i)
  const f = view.get('form')
  const inputs = f.findAll('input[type="text"], input:not([type])')
  await inputs[0]!.setValue('111')
  await inputs[1]!.setValue('Profissional DEMONSTRATIVO')
  for (const sel of f.findAll('select')) if (sel.findAll('option').some((o) => o.element.value === 'SP')) await sel.setValue('SP')
  for (const box of f.findAll('input[type="checkbox"]').slice(0, 1)) await box.setValue(true)
  await f.get('input[type="date"]').setValue('2026-12-01')
  await attachPdf(view)
  await f.trigger('submit'); await flushPromises()
  expect(s.puts).toHaveLength(1)
  await inputs[0]!.setValue('222')
  await f.trigger('submit'); await flushPromises()
  expect(s.saved).toHaveLength(1)
  expect(s.saved[0]).toMatchObject({ number: '222', document_version_id: 'versao-2' })
  expect(s.puts.map((p) => p.title)).toEqual(['ART 111', 'ART 222'])
})

it('edição com documento interno ativo: mudando o número, o PDF vai para um documento novo com o título atual', async () => {
  s.rows = [row]
  const view = await openForm(/editar registro/i)
  const f = view.get('form')
  await attachPdf(view)
  await f.trigger('submit'); await flushPromises()
  // Número igual ao do registro: nova versão do documento que já existe.
  expect(s.puts).toEqual([expect.objectContaining({ documentId: 'doc-1' })])
  await f.findAll('input[type="text"], input:not([type])')[0]!.setValue('222')
  await f.trigger('submit'); await flushPromises()
  expect(s.puts).toHaveLength(2)
  expect(s.puts[1]).toMatchObject({ title: 'ART 222' })
  expect(s.puts[1]!.documentId).toBeUndefined()
  expect(s.saved[0]).toMatchObject({ number: '222', document_version_id: 'versao-2' })
})
