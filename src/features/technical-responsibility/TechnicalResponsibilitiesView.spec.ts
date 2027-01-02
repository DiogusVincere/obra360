import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import View from './TechnicalResponsibilitiesView.vue'

type Put = { title?: string; documentId?: string }
const s = vi.hoisted(() => ({ failSave: 1, saved: [] as unknown[], puts: [] as Put[], rows: [] as unknown[], errors: [] as object[], tried: [] as unknown[], updatedIds: [] as unknown[], docs: [] as unknown[] }))
const flags = vi.hoisted(() => ({ failRead: false, hang: false }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ edit: true }) }))
// Cada envio devolve uma versão diferente: o teste confere qual delas foi vinculada.
vi.mock('@/features/projects/storage', () => ({ documentStorage: { put: async (p: Put) => { s.puts.push(p); return `versao-${s.puts.length}` } } }))
vi.mock('@/services/supabase', () => {
  const chain = (result: () => unknown): object => new Proxy({}, { get: (_, prop) => prop === 'then'
    ? (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok) : () => chain(result) })
  const save = (row: unknown) => chain(() => {
    s.tried.push(row)
    const next = s.errors.shift()
    if (next) return { data: null, error: next }
    if (s.failSave) { s.failSave--; return { data: null, error: { message: 'Failed to fetch' } } }
    s.saved.push(row); return { data: null, error: null }
  })
  const read = (table: string) => {
    if (table === 'projects' && flags.hang) return new Promise(() => {})
    if (table === 'projects') return { data: { name: 'Obra DEMONSTRATIVA', status: 'in_progress', archived_at: null }, error: null }
    if (table === 'technical_responsibilities') return flags.failRead ? { data: null, error: { message: 'Falha DEMONSTRATIVA' } } : { data: s.rows, error: null }
    if (table === 'documents') return { data: s.docs, error: null }
    if (table === 'document_versions') return { data: { document_id: 'doc-1', documents: { archived_at: null, visible_to_client: false } }, error: null }
    return { data: [], error: null }
  }
  // A atualização anota o id filtrado: o teste confere que o segundo envio troca o registro já gravado.
  const update = (row: unknown) => ({ eq: function eq(this: unknown, key: string, value: unknown): object {
    if (key === 'id') s.updatedIds.push(value)
    return key === 'id' ? save(row) : { eq }
  } })
  return { supabase: { from: (table: string) => ({ select: () => chain(() => read(table)), insert: save, update }) } }
})

beforeEach(() => { flags.failRead = false; flags.hang = false; s.failSave = 1; s.saved = []; s.puts = []; s.rows = []; s.errors = []; s.tried = []; s.updatedIds = []; s.docs = [] })

const row = {
  id: 'r1', type: 'ART', council: 'CREA', number: '111', professional_name: 'Profissional DEMONSTRATIVO', uf: 'SP',
  registered_on: '2026-12-01', closed_on: null, status: 'active', activities: ['execution'], parent_id: null, document_version_id: 'versao-0',
}

it('rede que não responde: depois de 15 s sai do "Carregando" e diz para conferir a internet', async () => {
  vi.useFakeTimers()
  flags.hang = true
  const view = mount(View, { props: { orgId: 'org', projectId: 'obra' } })
  await flushPromises()
  expect(view.text()).toContain('Carregando')
  await vi.advanceTimersByTimeAsync(15_000)
  expect(view.text()).not.toContain('Carregando')
  expect(view.get('[role="alert"]').text()).toContain('O servidor não respondeu')
  view.unmount()
  vi.useRealTimers()
})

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

it('número trocado sem PDF novo: recusa em vez de manter o comprovante do número antigo', async () => {
  s.rows = [row]
  s.failSave = 0
  const view = await openForm(/editar registro/i)
  const f = view.get('form')
  await f.findAll('input[type="text"], input:not([type])')[0]!.setValue('222')
  await f.trigger('submit'); await flushPromises()
  expect(view.text()).toContain('O PDF anexado é do registro ART 111')
  expect(s.tried).toHaveLength(0)
  // Corrigindo só o nome, o comprovante continua o mesmo.
  await f.findAll('input[type="text"], input:not([type])')[0]!.setValue('111')
  await f.findAll('input[type="text"], input:not([type])')[1]!.setValue('Profissional DEMONSTRATIVO corrigido')
  await f.trigger('submit'); await flushPromises()
  expect(s.saved[0]).toMatchObject({ number: '111', document_version_id: 'versao-0' })
})

it('US-07: a tela diz que o sistema só registra e que a emissão e a baixa são feitas no conselho', async () => {
  const view = mount(View, { props: { orgId: 'org', projectId: 'obra' } })
  await flushPromises()
  expect(view.text()).toContain('O sistema registra; a emissão e a baixa são feitas no conselho profissional.')
  view.unmount()
})

it('trocar de registro ou abrir um novo com texto digitado pergunta antes de descartar', async () => {
  s.rows = [row, { ...row, id: 'r2', number: '333' }]
  const view = await openForm(/editar registro/i)
  const name = () => view.get('form').findAll('input[type="text"], input:not([type])')[1]!
  await name().setValue('Nome digitado DEMONSTRATIVO')
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await view.findAll('button').find((b) => /novo registro/i.test(b.text()))!.trigger('click')
  await view.findAll('button').filter((b) => /editar registro/i.test(b.text()))[1]!.trigger('click')
  expect(confirm).toHaveBeenCalledTimes(2)
  expect((name().element as HTMLInputElement).value).toBe('Nome digitado DEMONSTRATIVO')
  confirm.mockReturnValue(true)
  await view.findAll('button').find((b) => /novo registro/i.test(b.text()))!.trigger('click')
  expect((name().element as HTMLInputElement).value).toBe('')
  confirm.mockRestore()
})

// A primeira tentativa grava, mas a resposta se perde; a repetição recebe "já existe" (23505).
async function lostResponse(changeBeforeRetry: boolean) {
  s.failSave = 0
  s.errors = [{ message: 'Failed to fetch' }, { code: '23505', message: 'duplicate key value violates unique constraint' }]
  const view = await openForm(/novo registro/i)
  const f = view.get('form')
  const inputs = f.findAll('input[type="text"], input:not([type])')
  await inputs[0]!.setValue('444')
  await inputs[1]!.setValue('Profissional DEMONSTRATIVO')
  for (const sel of f.findAll('select')) if (sel.findAll('option').some((o) => o.element.value === 'SP')) await sel.setValue('SP')
  await f.findAll('input[type="checkbox"]')[0]!.setValue(true)
  await f.get('input[type="date"]').setValue('2026-12-01')
  await f.trigger('submit'); await flushPromises()
  s.rows = [{ ...(s.tried[0] as object) }]
  if (changeBeforeRetry) await inputs[1]!.setValue('Outro profissional DEMONSTRATIVO')
  await f.trigger('submit'); await flushPromises()
  const ids = s.tried.map((r) => (r as { id: string }).id)
  expect(ids).toHaveLength(2)
  expect(ids[1]).toBe(ids[0])
  return { view, f, id: ids[0] }
}

it('resposta perdida e repetição igual: "já existe" conta como gravado', async () => {
  const { view } = await lostResponse(false)
  expect(view.find('form').exists()).toBe(false)
  expect(view.get('#tr-notice').text()).toBe('Registro salvo.')
})

it('resposta perdida e campo mudado antes de repetir: avisa, passa a editar o gravado e o próximo envio o atualiza', async () => {
  const { view, f, id } = await lostResponse(true)
  expect(view.get('[role="alert"]').text()).toBe('Este registro já tinha sido gravado antes, com outros dados. Para trocar pelos que estão na tela, salve de novo.')
  expect(f.get('legend').text()).toBe('Editar registro')
  expect((f.findAll('input[type="text"], input:not([type])')[1]!.element as HTMLInputElement).value).toBe('Outro profissional DEMONSTRATIVO')
  await f.trigger('submit'); await flushPromises()
  expect(s.updatedIds).toEqual([id])
  expect(s.saved.at(-1)).toMatchObject({ professional_name: 'Outro profissional DEMONSTRATIVO' })
  expect(view.find('form').exists()).toBe(false)
})

it('erro de validação marca o campo, liga à mensagem e leva o foco a ele', async () => {
  const view = await openForm(/novo registro/i)
  const f = view.get('form')
  const inputs = f.findAll('input[type="text"], input:not([type])')
  await inputs[0]!.setValue('555')
  await inputs[1]!.setValue('Profissional DEMONSTRATIVO')
  await f.findAll('input[type="checkbox"]')[0]!.setValue(true)
  await f.get('input[type="date"]').setValue('2026-12-01')
  await f.trigger('submit'); await flushPromises()
  const uf = view.get('#tr-uf')
  expect(view.get('#tr-error').text()).toBe('Selecione uma UF.')
  expect(uf.attributes('aria-invalid')).toBe('true')
  expect(uf.attributes('aria-describedby')).toBe('tr-error')
  expect(document.activeElement).toBe(uf.element)
  expect(s.tried).toHaveLength(0)
  // Abrir outro formulário limpa a marca: nada aponta para a mensagem que sumiu.
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await view.findAll('button').find((b) => /novo registro/i.test(b.text()))!.trigger('click')
  expect(view.get('#tr-uf').attributes('aria-invalid')).toBeUndefined()
  expect(view.get('#tr-uf').attributes('aria-describedby')).toBeUndefined()
  vi.restoreAllMocks()
  view.unmount()
})

it('botões repetidos de cada registro têm nome distinto para o leitor de tela', async () => {
  // Mesmo tipo e número em UFs diferentes: a UF desempata o nome.
  s.rows = [row, { ...row, id: 'r2', uf: 'RJ', document_version_id: 'versao-9' }]
  const view = mount(View, { props: { orgId: 'org', projectId: 'obra' } })
  await flushPromises()
  const names = view.findAll('li button').map((b) => b.attributes('aria-label'))
  expect(names).toEqual(['Baixar PDF de ART 111 SP', 'Editar registro ART 111 SP', 'Baixar PDF de ART 111 RJ', 'Editar registro ART 111 RJ'])
  view.unmount()
})

it('número trocado: o PDF do registro antigo sai da lista e, se escolhido antes, é recusado', async () => {
  s.rows = [row]
  s.failSave = 0
  // O documento do registro antigo tem duas versões: nenhuma das duas pode ir para o registro novo.
  s.docs = [{ id: 'doc-111', title: 'ART 111', document_versions: [{ id: 'versao-0', version: 2 }, { id: 'versao-1', version: 1 }] },
    { id: 'doc-222', title: 'ART 222', document_versions: [{ id: 'versao-9', version: 1 }] }]
  const view = await openForm(/editar registro/i)
  const f = view.get('form')
  const pick = () => f.findAll('select').find((sel) => sel.findAll('option').some((o) => o.element.value === 'versao-9'))!
  await pick().setValue('versao-1')
  expect(f.get('input[type="file"]').attributes('disabled')).toBeDefined()
  await f.findAll('input[type="text"], input:not([type])')[0]!.setValue('222')
  expect(pick().findAll('option').map((o) => o.element.value)).toEqual(['', 'versao-9'])
  // A escolha saiu da lista: o campo de arquivo volta a valer para anexar o comprovante novo.
  expect((pick().element as HTMLSelectElement).value).toBe('')
  expect(f.get('input[type="file"]').attributes('disabled')).toBeUndefined()
  await f.trigger('submit'); await flushPromises()
  expect(view.text()).toContain('O PDF anexado é do registro ART 111')
  expect(s.tried).toHaveLength(0)
})

it('PDF escolhido no aparelho e não enviado: trocar de registro pergunta antes de descartar', async () => {
  s.rows = [row, { ...row, id: 'r2', number: '333' }]
  const view = await openForm(/editar registro/i)
  await attachPdf(view)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await view.findAll('button').filter((b) => /editar registro/i.test(b.text()))[1]!.trigger('click')
  expect(confirm).toHaveBeenCalledTimes(1)
  confirm.mockRestore()
})

it('gravou e a releitura da lista falha: confirma "Registro salvo." e avisa que a lista não atualizou, sem erro nem formulário aberto', async () => {
  s.failSave = 0
  const view = await openForm(/novo registro/i)
  const f = view.get('form')
  const inputs = f.findAll('input[type="text"], input:not([type])')
  await inputs[0]!.setValue('555')
  await inputs[1]!.setValue('Profissional DEMONSTRATIVO')
  for (const sel of f.findAll('select')) if (sel.findAll('option').some((o) => o.element.value === 'SP')) await sel.setValue('SP')
  await f.findAll('input[type="checkbox"]')[0]!.setValue(true)
  await f.get('input[type="date"]').setValue('2026-12-01')
  flags.failRead = true
  await f.trigger('submit'); await flushPromises()
  expect(view.find('[role="alert"]').text()).toBe('')
  expect(s.saved).toHaveLength(1)
  expect(view.find('form').exists()).toBe(false)
  expect(view.get('#tr-notice').text()).toContain('Registro salvo.')
  expect(view.get('#tr-notice').text()).toContain('A lista não foi atualizada; recarregue a página antes de repetir.')
})
