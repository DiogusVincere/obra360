import 'fake-indexeddb/auto'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '@/features/offline/db'
import { enterReadOnly, leaveReadOnly } from '@/features/offline/readOnlyMode'
import { syncState } from '@/features/offline/sync'
import { listSnapshots } from './api'
import { hasOpenEdits, hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import WbsView from './WbsView.vue'

const START = vi.hoisted(() => ({ name: 'Alvenaria DEMONSTRATIVO', weight: 1, percent: 10, opStatus: 'in_progress' }))
const answers = vi.hoisted(() => ({ link: null as unknown, wait: null as Promise<void> | null, edit: false, second: false, empty: false, ...START }))
const setWeight = vi.hoisted(() => vi.fn(async () => undefined))
const createNode = vi.hoisted(() => vi.fn(async () => undefined))
const submit = vi.hoisted(() => vi.fn(async (): Promise<string> => 'sent'))
vi.mock('@/services/supabase', () => {
  const query = (answer: () => unknown) => {
    const chain: Record<string, unknown> = {}
    for (const method of ['select', 'eq', 'is', 'order', 'retry', 'abortSignal']) chain[method] = () => chain
    chain.maybeSingle = async () => answer()
    return chain
  }
  return {
    supabase: {
      from: (table: string) => query(() => (table === 'project_members' ? answers.link
        : { data: { name: 'Obra DEMONSTRATIVA', status: 'in_progress', archived_at: null }, error: null })),
    },
  }
})
vi.mock('@/shared/config', () => ({ config: { supabaseUrl: 'http://127.0.0.1:54321' } }))
const route = vi.hoisted(() => ({ value: null as unknown as { query: Record<string, string> } }))
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  route.value = reactive({ query: {} })
  return { useRoute: () => route.value }
})
vi.mock('@/features/offline/sync', async (original) => ({
  ...await original<typeof import('@/features/offline/sync')>(), submit,
}))
const session = vi.hoisted(() => ({ value: null as unknown as { user: { id: string } | null } }))
vi.mock('@/features/auth/session', async () => {
  const { reactive } = await import('vue')
  session.value = reactive({ user: { id: 'user' } })
  return { useSessionStore: () => session.value }
})
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: answers.edit, manageUsers: false }) }))
vi.mock('./api', async (original) => ({
  ...await original<typeof import('./api')>(),
  listWbs: async () => {
    await answers.wait
    const first = { id: 'servico', parent_id: null, kind: 'service', name: answers.name, position: 1,
      weight: answers.weight, percent: answers.percent, measurement_method: 'percent', op_status: answers.opStatus, active: true, quality_status: 'not_applicable', visible_to_client: true }
    if (answers.empty) return []
    return answers.second ? [first, { ...first, id: 'outro', name: 'Reboco DEMONSTRATIVO', position: 2, percent: 20 }] : [first]
  },
  getProgress: async () => ({ project: { physical: null, validated: null, weightsDefaulted: false }, byNode: new Map() }),
  listSnapshots: vi.fn(async () => []),
  listTemplates: async () => [{ id: 'modelo', name: 'Modelo DEMONSTRATIVO', description: null, is_demo: false }],
  updateNode: async () => undefined,
  setWeight,
  createNode,
}))

const ALLOWED = { data: { can_update_services: true, can_publish: false }, error: null }
let view: VueWrapper

beforeEach(async () => {
  answers.wait = null
  answers.edit = false
  answers.second = false
  answers.empty = false
  route.value.query = {}
  session.value.user = { id: 'user' }
  submit.mockReset().mockResolvedValue('sent')
  Object.assign(answers, START)
  await db.cache.clear()
  await db.outbox.clear()
})
afterEach(() => { view?.unmount(); leaveReadOnly(); vi.restoreAllMocks() })

async function open(link: unknown, attach = false) {
  view?.unmount()
  answers.link = link
  view = mount(WbsView, { props: { orgId: 'org', projectId: 'obra' }, attachTo: attach ? document.body : undefined,
    global: { stubs: { RouterLink: true, WbsTemplates: true } } })
}
const photo = () => view.find('[data-testid="foto-rapida-servico"]').exists()
const savedAccess = async () => (await db.cache.get('user:wbs-access:org:obra'))?.value

it('falha de rede só no vínculo com a obra usa a permissão salva no aparelho e não a substitui', async () => {
  await open(ALLOWED)
  await vi.waitFor(() => expect(photo()).toBe(true))

  await open({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' } })
  await vi.waitFor(() => expect(photo()).toBe(true))
  expect(await savedAccess()).toMatchObject({ update: true })
})

it('erro do servidor no vínculo aparece na tela em vez de parecer falta de permissão', async () => {
  await open({ data: null, error: { message: 'permission denied for table project_members', code: '42501' } })
  await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(true))
  expect(await savedAccess()).toBeUndefined()
})

it('rede lenta: a árvore que chega depois da cópia aparece sozinha e tira o aviso de cópia', async () => {
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  let arrive!: () => void
  answers.wait = new Promise((resolve) => { arrive = resolve })
  answers.name = 'Alvenaria nova DEMONSTRATIVO'
  await open(ALLOWED)
  await vi.waitFor(() => expect(view.text()).toContain('O servidor ainda não respondeu. Mostrando a EAP'), { timeout: 5_000 })
  expect(view.text()).not.toContain('Alvenaria nova')
  arrive()
  await vi.waitFor(() => expect(view.text()).toContain('Alvenaria nova DEMONSTRATIVO'))
  expect(view.text()).not.toContain('ainda não respondeu')
}, 15_000)

it('releitura em andamento: a árvore e o item aberto continuam montados, com o que foi digitado', async () => {
  answers.edit = true
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  // Permissão vinda da cópia do aparelho (sem rede no vínculo): ao voltar a rede a tela relê tudo.
  await open({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' } })
  await vi.waitFor(() => expect(view.find('#wbs-item-servico').exists()).toBe(true))
  await view.get('#wbs-item-servico').trigger('click')
  const weight = () => view.findAll('label').filter((l) => l.text().startsWith('Peso')).map((l) => l.find('input')).find((i) => i.exists())!
  await weight().setValue('7')
  answers.wait = new Promise(() => undefined)
  window.dispatchEvent(new Event('online'))
  await vi.waitFor(() => expect(view.text()).toContain('Atualizando a EAP'))
  // Releitura ainda em andamento: a árvore e o item aberto seguem montados, com o que foi digitado.
  expect(view.find('#wbs-item-servico').exists()).toBe(true)
  expect((weight().element as HTMLInputElement).value).toBe('7')
}, 15_000)

it('rede lenta: EAP recusada (403) não volta à tela quando as permissões chegam depois', async () => {
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  let refuse!: (err: unknown) => void
  let grant!: (link: unknown) => void
  answers.wait = new Promise((_resolve, reject) => { refuse = reject })
  await open(new Promise((resolve) => { grant = resolve }))
  await vi.waitFor(() => expect(view.text()).toContain('O servidor ainda não respondeu. Mostrando a EAP'), { timeout: 5_000 })
  refuse(Object.assign(new Error('permission denied'), { code: '42501', status: 403 }))
  await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(true))
  grant(ALLOWED)
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(view.text()).not.toContain('Alvenaria')
}, 15_000)

/** Muda um campo do item e salva com a releitura presa em `wait`; devolve o campo. */
async function change(label: string, value: string, wait: () => Promise<void>) {
  answers.edit = true
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  await view.get('#wbs-item-servico').trigger('click')
  const field = (text = label) => view.findAll('label').filter((l) => l.text().startsWith(text)).map((l) => l.find('input')).find((i) => i.exists())!
  await field().setValue(value)
  if (label === 'Peso') await field('Motivo da mudança').setValue('motivo')
  answers.wait = wait()
  await view.findAll('form').find((f) => f.element.contains(field().element))!.trigger('submit')
  return field
}

it.each([
  { label: 'Nome', value: 'Alvenaria renomeada', done: 'Nome atualizado.' },
  { label: 'Peso', value: '7', done: 'Peso atualizado.' },
  { label: 'Percentual executado', value: '60', done: 'Progresso salvo.' },
])('salvar $label com a releitura lenta ou sem rede: o campo não volta ao valor antigo da cópia', async ({ label, value, done }) => {
  let arrive!: () => void
  let field = await change(label, value, () => new Promise((resolve) => { arrive = resolve }))
  await new Promise((resolve) => setTimeout(resolve, 2_800))
  expect(field().element.value).toBe(value)
  expect(view.text()).not.toContain(done)
  Object.assign(answers, { name: 'Alvenaria renomeada', weight: 7, percent: 60 })
  arrive()
  await vi.waitFor(() => expect(view.text()).toContain(done))
  expect(field().element.value).toBe(value)

  Object.assign(answers, START)
  await db.cache.clear()
  await db.outbox.clear()
  answers.wait = null
  field = await change(label, value, () => Promise.reject(new TypeError('Failed to fetch')))
  await vi.waitFor(() => expect(view.text()).toContain(done))
  expect(field().element.value).toBe(value)
}, 15_000)

const panelOpen = (id: string) => view.find(`#wbs-painel-titulo-${id}`).exists()
/** Permissão vinda do aparelho (o vínculo falha por rede): a fila enviada relê tudo com load(false, true). */
async function openFromLink(id: string) {
  Object.assign(answers, { edit: true, second: true })
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  route.value.query = { servico: id }
  await open({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' } })
  await vi.waitFor(() => expect(panelOpen(id)).toBe(true))
}
/** Releitura de fundo que chegou: o nome novo na tela prova que ela passou. */
async function backgroundReload() {
  answers.name = 'Alvenaria relida DEMONSTRATIVO'
  syncState.lastSentAt++
  await vi.waitFor(() => expect(view.text()).toContain('Alvenaria relida DEMONSTRATIVO'))
  await flushPromises()
}

it('link ?servico=: releitura de fundo com outro item aberto e texto digitado não pergunta nem troca', async () => {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(true)
  await openFromLink('servico')
  await view.get('#wbs-item-outro').trigger('click')
  const weight = view.findAll('label').filter((l) => l.text().startsWith('Peso')).map((l) => l.find('input')).find((i) => i.exists())!
  await weight.setValue('7')
  ask.mockClear()
  await backgroundReload()
  expect(ask).not.toHaveBeenCalled()
  expect(panelOpen('outro')).toBe(true)
  expect(panelOpen('servico')).toBe(false)
  expect((weight.element as HTMLInputElement).value).toBe('7')
})

it('link ?servico=: o item que a pessoa fechou não reabre numa releitura de fundo', async () => {
  await openFromLink('servico')
  await view.get('#wbs-item-servico').trigger('click')
  expect(panelOpen('servico')).toBe(false)
  await backgroundReload()
  expect(panelOpen('servico')).toBe(false)
})

it('link ?servico=: o item que ainda não tinha chegado abre no "Tentar de novo"', async () => {
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  // A cópia do aparelho não tem o item do link e o servidor demora: nada abre ainda.
  route.value.query = { servico: 'outro' }
  let arrive!: () => void
  answers.wait = new Promise((resolve) => { arrive = resolve })
  answers.second = true
  await open(ALLOWED)
  await vi.waitFor(() => expect(view.text()).toContain('O servidor ainda não respondeu'), { timeout: 5_000 })
  expect(panelOpen('outro')).toBe(false)
  answers.wait = null
  await view.findAll('button').find((b) => b.text() === 'Tentar de novo')!.trigger('click')
  await vi.waitFor(() => expect(panelOpen('outro')).toBe(true))
  arrive()
})

it('link ?servico=: troca de conta com a mesma URL abre de novo o item do link', async () => {
  Object.assign(answers, { edit: true, second: true })
  route.value.query = { servico: 'outro' }
  await open(ALLOWED)
  await vi.waitFor(() => expect(panelOpen('outro')).toBe(true))
  // A troca de conta limpa a tela (clearState) e relê: sem zerar o link seguido, o item não abriria de novo.
  session.value.user = { id: 'outra-conta' }
  // A leitura da conta nova chegou (a cópia dela é gravada no aparelho com o id dela).
  await vi.waitFor(async () => expect(await db.cache.get('outra-conta:wbs-tree:org:obra')).toBeDefined())
  await flushPromises()
  expect(panelOpen('outro')).toBe(true)
})

it('link ?servico=: depois de uma recusa tardia, a próxima leitura abre de novo o item do link', async () => {
  Object.assign(answers, { edit: true, second: true })
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  route.value.query = { servico: 'outro' }
  let refuse!: (err: unknown) => void
  let grant!: (link: unknown) => void
  answers.wait = new Promise((_resolve, reject) => { refuse = reject })
  await open(new Promise((resolve) => { grant = resolve }))
  // A cópia do aparelho já abre o item do link; a recusa do servidor chega depois e limpa a tela.
  await vi.waitFor(() => expect(panelOpen('outro')).toBe(true), { timeout: 5_000 })
  refuse(Object.assign(new Error('permission denied'), { code: '42501', status: 403 }))
  await vi.waitFor(() => expect(panelOpen('outro')).toBe(false))
  grant(ALLOWED)
  answers.wait = null
  // A permissão voltou: a fila enviada relê (como a volta da rede) e o link abre de novo.
  syncState.lastSentAt++
  await vi.waitFor(() => expect(panelOpen('outro')).toBe(true))
}, 15_000)

it('link ?servico=: outro link na mesma obra abre o item novo', async () => {
  await openFromLink('servico')
  route.value.query = { servico: 'outro' }
  await vi.waitFor(() => expect(panelOpen('outro')).toBe(true))
  expect(panelOpen('servico')).toBe(false)
})

it('lista de fotografias de progresso: a resposta antiga não cobre a mais nova', async () => {
  const shot = (id: string, physical: number) => ({ id, kind: 'manual', taken_at: '2026-12-01T12:00:00Z', published: false,
    physical_percent: physical, validated_percent: null })
  await open({ data: { can_update_services: true, can_publish: true }, error: null })
  await vi.waitFor(() => expect(listSnapshots).toHaveBeenCalled())
  await flushPromises()
  let old!: (list: unknown) => void
  vi.mocked(listSnapshots).mockClear()
    .mockReturnValueOnce(new Promise((resolve) => { old = resolve }) as never)
    .mockResolvedValueOnce([shot('nova', 22)] as never)
  syncState.lastSentAt++
  await vi.waitFor(() => expect(listSnapshots).toHaveBeenCalledTimes(1))
  syncState.lastSentAt++
  await vi.waitFor(() => expect(view.text()).toContain('físico 22'))
  old([shot('velha', 11)])
  await flushPromises()
  expect(view.text()).toContain('físico 22')
  expect(view.text()).not.toContain('físico 11')
})

it('somente leitura: nenhum campo da EAP aceita digitação, e abrir e fechar o item continuam', async () => {
  answers.edit = true
  await open(ALLOWED)
  await vi.waitFor(async () => expect(await db.cache.count()).toBe(2))
  view.unmount()
  enterReadOnly({ uid: 'user', email: null, expiresAtMs: Date.now() - 1, iatMs: null })
  view = mount(WbsView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  const button = (label: string) => view.findAll('button').find((item) => item.text().includes(label))
  await vi.waitFor(() => expect(button(START.name)).toBeTruthy())
  await button(START.name)!.trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('Modelo DEMONSTRATIVO'))

  // O jsdom não repassa o bloqueio do fieldset aos campos: confere o próprio campo e os fieldsets em volta.
  const locked = (el: Element) => el.hasAttribute('disabled') || !!el.closest('fieldset[disabled]')
  const fields = view.findAll('input, select, textarea').filter((item) => item.attributes('hidden') === undefined)
  // Progresso, justificativa, item, peso, inspeção, foto, modelo e item novo.
  expect(fields.length).toBeGreaterThan(15)
  expect(fields.filter((item) => !locked(item.element)).map((item) => item.element.parentElement?.textContent?.trim())).toEqual([])
  expect(locked(button('Tentar de novo')!.element)).toBe(true)
  // Item aberto com os campos travados: sair da tela ou recarregar não pergunta.
  expect(hasUnsavedEdits()).toBe(false)

  expect(locked(button('Fechar item')!.element)).toBe(false)
  await button('Fechar item')!.trigger('click')
  expect(button('Fechar item')).toBeUndefined()
  expect(locked(button(START.name)!.element)).toBe(false)
})

const input = (label: string) => view.findAll('label').filter((l) => l.text().startsWith(label)).map((l) => l.find('input')).find((i) => i.exists())!
const item = (id: string) => view.get(`#wbs-item-${id}`)
/** Dois serviços na tela, o primeiro aberto, e o envio preso até `answer` ou `refuse`. */
async function openTwo() {
  Object.assign(answers, { edit: true, second: true })
  let answer!: (result: string) => void
  let refuse!: (err: unknown) => void
  submit.mockImplementation(() => new Promise((resolve, reject) => { answer = resolve; refuse = reject }))
  await open(ALLOWED)
  await vi.waitFor(() => expect(view.find('#wbs-item-outro').exists()).toBe(true))
  await item('servico').trigger('click')
  return { answer: (result: string) => answer(result), refuse: (err: unknown) => refuse(err) }
}

// O progresso fica desabilitado durante o envio; peso, nome e planejado não.
it('peso digitado em outro serviço durante a gravação não volta ao antigo, mesmo igual ao que foi gravado', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await openTwo()
  let saved!: () => void
  setWeight.mockImplementationOnce(() => new Promise((resolve) => { saved = () => resolve(undefined) }))
  await input('Peso').setValue('7')
  await input('Motivo da mudança').setValue('motivo')
  await view.findAll('form').find((f) => f.element.contains(input('Peso').element))!.trigger('submit')
  await item('outro').trigger('click')
  await input('Peso').setValue('7')
  saved()
  await vi.waitFor(() => expect(view.text()).toContain('Peso atualizado.'))
  expect(input('Peso').element.value).toBe('7')
  expect(hasOpenEdits()).toBe(true)
})

it('peso devolvido ao valor original durante a gravação fica como foi digitado', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await openTwo()
  let saved!: () => void
  setWeight.mockImplementationOnce(() => new Promise((resolve) => { saved = () => resolve(undefined) }))
  const original = input('Peso').element.value
  await input('Peso').setValue('7')
  await input('Motivo da mudança').setValue('motivo')
  await view.findAll('form').find((f) => f.element.contains(input('Peso').element))!.trigger('submit')
  await input('Peso').setValue(original)
  await item('outro').trigger('click')
  expect(confirm).toHaveBeenCalledOnce()
  // O servidor já devolve o valor gravado.
  answers.weight = 7
  saved()
  await vi.waitFor(() => expect(view.text()).toContain('Peso atualizado.'))
  expect(input('Peso').element.value).toBe(original)
  expect(hasOpenEdits()).toBe(true)
})

it('progresso digitado em outro serviço não volta ao antigo ao salvar o peso dele', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const { answer } = await openTwo()
  const submitFormOf = (label: string) => view.findAll('form').find((f) => f.element.contains(input(label).element))!.trigger('submit')
  await input('Percentual executado').setValue('100')
  await submitFormOf('Percentual executado')
  await item('outro').trigger('click')
  answer('sent')
  await vi.waitFor(() => expect(view.text()).toContain('Progresso salvo.'))
  await input('Percentual executado').setValue('100')
  await input('Peso').setValue('5')
  await input('Motivo da mudança').setValue('motivo')
  await submitFormOf('Peso')
  await vi.waitFor(() => expect(view.text()).toContain('Peso atualizado.'))
  expect(input('Percentual executado').element.value).toBe('100')
})

it('motivo escrito em outro serviço durante o envio não é apagado', async () => {
  const { answer } = await openTwo()
  await view.findAll('button').find((b) => b.text().startsWith('Concluir'))!.trigger('click')
  expect(submit).toHaveBeenCalledOnce()
  await item('outro').trigger('click')
  await input('Justificativa').setValue('Motivo do outro DEMONSTRATIVO')
  const field = view.findAll('input').find((i) => i.element.value === 'Motivo do outro DEMONSTRATIVO')!
  answer('sent')
  await flushPromises()
  await vi.waitFor(() => expect(input('Percentual executado').element.matches(':disabled')).toBe(false))
  expect(field.element.value).toBe('Motivo do outro DEMONSTRATIVO')
})

it('envio em curso, mesmo sem texto, conta para a pergunta ao sair; a recusa diz de qual serviço é', async () => {
  const { refuse } = await openTwo()
  expect(hasOpenEdits()).toBe(false)
  await view.findAll('button').find((b) => b.text().startsWith('Concluir'))!.trigger('click')
  expect(hasOpenEdits()).toBe(true)
  await item('outro').trigger('click')
  refuse(Object.assign(new Error('Transição inválida.'), { code: '23514' }))
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toContain('Alvenaria DEMONSTRATIVO: Transição inválida.'))
  expect(hasOpenEdits()).toBe(false)
})

it('abrir outro serviço durante o envio não pergunta pelo que está sendo gravado, só pelo resto', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const { refuse } = await openTwo()
  const form = (label: string) => view.findAll('form').find((f) => f.element.contains(input(label).element))!
  // Redução: leva também a justificativa.
  await input('Percentual executado').setValue('5')
  await form('Percentual executado').findAll('input')[1]!.setValue('Medição corrigida DEMONSTRATIVO')
  await form('Percentual executado').trigger('submit')
  expect(submit).toHaveBeenCalledOnce()
  await input('Peso').setValue('7')
  await item('outro').trigger('click')
  expect(confirm).toHaveBeenCalledOnce()
  expect(input('Peso').element.value).toBe('7')
  await input('Peso').setValue('1')
  // Falhou: o que foi digitado volta a contar como não salvo.
  refuse(Object.assign(new Error('Recusado.'), { code: '23514' }))
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe('Recusado.'))
  await item('outro').trigger('click')
  expect(confirm).toHaveBeenCalledTimes(2)
  await form('Percentual executado').trigger('submit')
  await item('outro').trigger('click')
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(view.find('#wbs-painel-outro').exists()).toBe(true)
})

it('trocar de serviço ou apertar Esc com texto digitado pergunta antes, inclusive o texto da foto', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await openTwo()
  await input('Percentual executado').setValue('60')
  await item('outro').trigger('click')
  await view.get('.item-panel').trigger('keydown', { key: 'Escape' })
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(input('Percentual executado').element.value).toBe('60')
  await input('Percentual executado').setValue('10')
  await input('Descrição').setValue('Foto DEMONSTRATIVA')
  await item('outro').trigger('click')
  expect(confirm).toHaveBeenCalledTimes(3)
  await input('Descrição').setValue('')
  await item('outro').trigger('click')
  expect(confirm).toHaveBeenCalledTimes(3)
  expect(input('Percentual executado').element.value).toBe('20')
})

it('"Ocultar do cliente" avisa que o item continua nos relatórios já publicados e não oculta se a pessoa desiste', async () => {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await openTwo()
  await view.findAll('button').find((b) => b.text() === 'Ocultar do cliente')!.trigger('click')
  await flushPromises()
  expect(ask.mock.calls.at(-1)![0]).toContain('nos relatórios já publicados')
  expect(ask.mock.calls.at(-1)![0]).toContain('"Retirar do portal"')
  expect(view.text()).not.toContain('Item oculto do cliente.')
})

it('progresso recusado depois de fechar a tela fica na fila como erro; com a tela aberta, sai como antes', async () => {
  await openTwo()
  await input('Percentual executado').setValue('50')
  await view.findAll('form').find((f) => f.element.contains(input('Percentual executado').element))!.trigger('submit')
  const options = (submit.mock.calls[0] as unknown[])[2] as { keepRejected: () => boolean }
  expect(options.keepRejected()).toBe(false)
  view.unmount()
  expect(options.keepRejected()).toBe(true)
  view = undefined as never
})

it.each(['cancelled', 'not_applicable'])('serviço %s: não oferece salvar planejado nem exigir inspeção, e diz como desfazer', async (opStatus) => {
  Object.assign(answers, { edit: true, opStatus })
  await open(ALLOWED)
  await vi.waitFor(() => expect(view.find('#wbs-item-servico').exists()).toBe(true))
  await item('servico').trigger('click')
  const botoes = view.findAll('button').map((b) => b.text())
  expect(botoes).not.toContain('Salvar planejado')
  expect(botoes).not.toContain('Exigir inspeção')
  expect(view.text()).toContain('desfaça o status')
})

it('envio guardado com erro num serviço é anunciado numa região viva que já existia', async () => {
  Object.assign(answers, { edit: true, second: true })
  await open(ALLOWED)
  await vi.waitFor(() => expect(view.find('#wbs-item-outro').exists()).toBe(true))
  const region = view.get('[data-testid="envio-com-erro"]')
  expect(region.attributes('role')).toBe('status')
  expect(region.text()).toBe('')
  const { enqueueAs } = await import('@/features/offline/sync')
  const op = await enqueueAs({ type: 'teste.erro', payload: {}, org_id: 'org', project_id: 'obra', target_id: 'servico', label: 'Progresso' }, 'user')
  await db.outbox.update(op.op_id, { status: 'error', last_error: 'recusado' })
  await vi.waitFor(() => expect(region.text()).toContain('Envio guardado neste aparelho com erro'))
  expect(region.text()).toContain(answers.name)
  // Nova falha no mesmo serviço: o texto muda (tentativas), então a região anuncia de novo.
  // Uma tentativa: singular.
  await db.outbox.update(op.op_id, { attempts: 1 })
  await vi.waitFor(() => expect(region.text()).toContain('(1 tentativa)'))
  expect(region.text()).not.toContain('1 tentativas')
  // Lido só depois do singular: o texto precisa mudar de novo para a região anunciar a nova falha.
  const before = region.text()
  await db.outbox.update(op.op_id, { attempts: 4 })
  await vi.waitFor(() => expect(region.text()).toContain('4 tentativas'))
  expect(region.text()).not.toBe(before)
})

// Quem só atualiza serviços (colaborador) não reabre o que concluiu: a tela pergunta antes de concluir.
const dialog = () => document.body.querySelector<HTMLElement>('[role="alertdialog"]')
const dialogButton = (label: string) => [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label)
async function openCompletionDialog(attach = false) {
  await open(ALLOWED, attach)
  await vi.waitFor(() => expect(view.find('#wbs-item-servico').exists()).toBe(true))
  await item('servico').trigger('click')
  await view.findAll('button').find((b) => b.text() === 'Concluir')!.trigger('click')
  await vi.waitFor(() => expect(dialog()).not.toBeNull())
}

it('colaborador: confirmar no diálogo muda a situação uma vez; cancelar não muda nada', async () => {
  await openCompletionDialog()
  dialogButton('Cancelar')!.click()
  await vi.waitFor(() => expect(dialog()).toBeNull())
  expect(submit).not.toHaveBeenCalled()
  await view.findAll('button').find((b) => b.text() === 'Concluir')!.trigger('click')
  await vi.waitFor(() => expect(dialog()).not.toBeNull())
  dialogButton('Concluir')!.click()
  await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1))
  expect((submit.mock.calls[0] as unknown[])[0]).toMatchObject({ type: 'service.status_change', payload: { nodeId: 'servico', to: 'finished' } })
})

it('colaborador sem rede e com o login vencido, com o diálogo aberto: confirmar fica bloqueado e não grava', async () => {
  await openCompletionDialog()
  enterReadOnly({ uid: 'user', email: null, expiresAtMs: Date.now() - 1, iatMs: null })
  await vi.waitFor(() => expect((dialogButton('Concluir') as HTMLButtonElement).disabled).toBe(true))
  expect(dialogButton('Concluir')!.getAttribute('aria-describedby')).toBe('faixa-somente-leitura')
  dialogButton('Concluir')!.click()
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(submit).not.toHaveBeenCalled()
})

it('o botão de mostrar ou ocultar o serviço ao cliente diz de qual serviço se trata, começando pelo texto visível', async () => {
  Object.assign(answers, { edit: true, second: true })
  await open(ALLOWED)
  await vi.waitFor(() => expect(view.find('#wbs-item-servico').exists()).toBe(true))
  await item('servico').trigger('click')
  const botao = view.findAll('button').find((b) => /^(Mostrar|Ocultar) (ao|do) cliente$/.test(b.text()))!
  expect(botao.attributes('aria-label')).toBe(`${botao.text()}: serviço ${answers.name}`)
})

it('confirmar concluir com um envio com erro no serviço fecha o diálogo, mostra o motivo e não grava', async () => {
  await openCompletionDialog(true)
  const { enqueueAs } = await import('@/features/offline/sync')
  // Payload completo: a tela mostra o estado pendente do serviço a partir dele (sem `to`, o status do serviço ficaria indefinido).
  const op = await enqueueAs({ type: 'service.status_change', payload: { nodeId: 'servico', to: 'in_progress', reason: null }, org_id: 'org', project_id: 'obra', target_id: 'servico', label: 'Status' }, 'user')
  await db.outbox.update(op.op_id, { status: 'error', last_error: 'recusado' })
  await vi.waitFor(() => expect(view.text()).toContain('Envio guardado neste aparelho com erro'))
  dialogButton('Concluir')!.click()
  await vi.waitFor(() => expect(dialog()).toBeNull())
  // O alerta do erro geral (a tela pode ter outros alertas): é ele que recebe o foco quando o diálogo fecha.
  const alerta = view.findAll('p.error[role="alert"]').find((p) => p.text().includes('envio com erro'))!
  expect(alerta).toBeDefined()
  expect(document.activeElement).toBe(alerta.element)
  expect(submit).not.toHaveBeenCalled()
  view.unmount()
  view = undefined as never
})

// US-12: "atualizar % ou quantidade do serviço em até 3 toques no modo campo". Cada interação do dedo conta um toque.
it('US-12: lançar o progresso leva até 3 toques, contando o toque que abre o serviço', async () => {
  await open(ALLOWED)
  await vi.waitFor(() => expect(view.find('#wbs-item-servico').exists()).toBe(true))
  let toques = 0
  await item('servico').trigger('click'); toques++ // 1: abrir o serviço
  await input('Percentual executado').setValue('60'); toques++ // 2: digitar o valor
  await view.findAll('form').find((f) => f.element.contains(input('Percentual executado').element))!.trigger('submit'); toques++ // 3: Salvar progresso
  expect(submit).toHaveBeenCalledOnce()
  expect((submit.mock.calls[0] as unknown[])[0]).toMatchObject({ type: 'progress_entry.create', target_id: 'servico' })
  expect(toques).toBeLessThanOrEqual(3)
})

/** Campo do formulário "Incluir item na EAP". */
const newField = (label: string) => view.get('form[aria-label="Incluir item na EAP"]').findAll('label')
  .filter((l) => l.text().startsWith(label)).map((l) => l.find('input')).find((i) => i.exists())!

it('incluir item: nome digitado para o próximo durante a gravação não é apagado; o enviado é limpo', async () => {
  answers.edit = true
  await open(ALLOWED)
  await vi.waitFor(() => expect(view.find('form[aria-label="Incluir item na EAP"]').exists()).toBe(true))
  let saved!: () => void
  createNode.mockImplementationOnce(() => new Promise((resolve) => { saved = () => resolve(undefined) }))
  await newField('Nome').setValue('Fundação DEMONSTRATIVA')
  await view.get('form[aria-label="Incluir item na EAP"]').trigger('submit')
  await newField('Nome').setValue('Sapatas DEMONSTRATIVO')
  saved()
  await vi.waitFor(() => expect(view.text()).toContain('Item incluído na EAP.'))
  expect(createNode).toHaveBeenCalledWith(expect.objectContaining({ name: 'Fundação DEMONSTRATIVA' }))
  expect((newField('Nome').element as HTMLInputElement).value).toBe('Sapatas DEMONSTRATIVO')
  expect(hasUnsavedEdits()).toBe(true)

  await view.get('form[aria-label="Incluir item na EAP"]').trigger('submit')
  await vi.waitFor(() => expect(createNode).toHaveBeenCalledTimes(2))
  await vi.waitFor(() => expect((newField('Nome').element as HTMLInputElement).value).toBe(''))
  expect(hasUnsavedEdits()).toBe(false)
})

it.each([[true, 'Aplique um modelo em "Modelos"'], [false, 'Peça ao administrador ou ao engenheiro para montá-la.']])(
  'EAP vazia (gestão: %s): diz o próximo passo do papel', async (edit, next) => {
    Object.assign(answers, { edit, empty: true })
    await open(ALLOWED)
    await vi.waitFor(() => expect(view.text()).toContain('A EAP desta obra ainda está vazia.'))
    expect(view.text()).toContain(next)
  })
