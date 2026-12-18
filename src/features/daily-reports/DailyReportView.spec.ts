import 'fake-indexeddb/auto'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '@/features/offline/db'
import { syncState } from '@/features/offline/sync'
import { addAddendum, closeReport, readReport, type Addendum, type Report } from './api'
import { reactive } from 'vue'
import { resetTransitionForTests, runTransitionHooks, switching } from '@/features/auth/transition'
import { hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import DailyReportView from './DailyReportView.vue'
import PhotoButton from '@/features/photos/PhotoButton.vue'
import { queueDraft } from './offline'
import { canSendPhotos, listServiceOptions } from './api'

const leaveGuard = vi.hoisted(() => ({ current: null as null | (() => boolean) }))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }),
  useRouter: () => ({ beforeEach: (guard: () => boolean) => { leaveGuard.current = guard; return () => {} } }) }))
const sessionMock = vi.hoisted(() => ({ current: null as unknown as { user: { id: string } | null } }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => sessionMock.current }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: true }) }))
// A exportação em PDF tem teste próprio; aqui fica fora da tela.
vi.mock('./LazyRdoPdfExport.vue', () => ({ default: { render: () => null } }))
vi.mock('./offline', async (original) => ({
  ...await original<typeof import('./offline')>(), queueDraft: vi.fn(),
}))
vi.mock('./api', () => ({
  addAddendum: vi.fn(), closeReport: vi.fn(), readReport: vi.fn(),
  canSendPhotos: vi.fn(),
  readProject: async () => ({ name: 'Obra DEMONSTRATIVA', status: 'in_progress', archived_at: null }),
  listReportDates: async () => [],
  listServiceOptions: vi.fn(),
}))

const draft = { id: 'rdo', revision: 1, status: 'draft' } as Report
const closed = { ...draft, status: 'closed', content_hash: 'hash-demonstrativo' } as const
const snapshot = (report: Report) => ({ report, workforce: [], equipment: [], services: [], photos: [], addenda: [], suggestedFrom: null })
const networkError = new TypeError('Failed to fetch')
let view: VueWrapper

beforeEach(async () => {
  vi.resetAllMocks()
  vi.mocked(canSendPhotos).mockResolvedValue(true)
  vi.mocked(listServiceOptions).mockResolvedValue([{ id: 'node', name: 'Alvenaria DEMONSTRATIVA' }])
  resetTransitionForTests()
  sessionMock.current = reactive({ user: { id: 'user' } as { id: string } | null })
  localStorage.clear()
  await db.cache.clear()
  await db.outbox.clear()
})

afterEach(() => {
  view?.unmount()
  vi.restoreAllMocks()
})

// Os dados simulados podem omitir serviços e fotos, como o cache antigo da tela.
async function open(data: object) {
  vi.mocked(readReport).mockResolvedValue(data as Awaited<ReturnType<typeof readReport>>)
  view = mount(DailyReportView, {
    props: { orgId: 'org', projectId: 'obra' },
    global: { stubs: { RouterLink: true } },
  })
  await vi.waitFor(() => expect(view.text()).toContain('Obra DEMONSTRATIVA'))
}

function button(label: string) {
  const match = view.findAll('button').find((item) => item.text() === label)
  if (!match) throw new Error(label)
  return match
}

const OFFLINE_AFTER_WRITE = 'Gravação confirmada, mas sem internet para atualizar o RDO. Quando ela voltar, a tela se atualiza; se não, toque em “Tentar carregar novamente”.'

function setOnline(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value)
  window.dispatchEvent(new Event(value ? 'online' : 'offline'))
}

it('mostra o aviso de sucesso só depois que a releitura obrigatória termina', async () => {
  await open(snapshot(draft))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(closeReport).mockResolvedValue()
  let finishReread!: (value: ReturnType<typeof snapshot>) => void
  vi.mocked(readReport).mockReturnValueOnce(new Promise((resolve) => { finishReread = resolve }))
  await button('Fechar RDO').trigger('click')
  await vi.waitFor(() => expect(readReport).toHaveBeenCalledTimes(2))

  expect(closeReport).toHaveBeenCalledExactlyOnceWith('rdo', 1)
  expect(view.text()).not.toContain('RDO fechado.')
  finishReread(snapshot(closed))
  await vi.waitFor(() => expect(view.text()).toContain('RDO fechado.'))
  expect(view.text()).toContain('hash-demonstrativo')
})

it('sem internet na releitura, avisa e bloqueia; ao voltar a conexão, relê sozinho e mostra o RDO fechado', async () => {
  await open(snapshot(draft))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(closeReport).mockResolvedValue()
  vi.mocked(readReport).mockRejectedValueOnce(networkError)
  await button('Fechar RDO').trigger('click')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe(OFFLINE_AFTER_WRITE))

  expect(closeReport).toHaveBeenCalledExactlyOnceWith('rdo', 1)
  expect(view.text()).not.toContain('RDO fechado.')
  expect(button('Salvar rascunho').attributes('disabled')).toBeDefined()
  expect(button('Fechar RDO').attributes('disabled')).toBeDefined()

  setOnline(false)
  vi.mocked(readReport).mockResolvedValue(snapshot(closed))
  await vi.waitFor(() => expect(view.text()).toContain('Você pode salvar o rascunho neste aparelho'))
  expect(readReport).toHaveBeenCalledTimes(2)
  setOnline(true)
  await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(false))
  expect(view.text()).toContain('RDO fechado.')
  expect(view.findAll('button').some((item) => item.text() === 'Salvar rascunho')).toBe(false)
})

it('rascunho com edição salvo e releitura sem internet: ao voltar a conexão, relê sozinho e libera a edição', async () => {
  vi.mocked(queueDraft).mockResolvedValue('sent')
  await open(snapshot(draft))
  await view.findAll('label').find((item) => item.text() === 'Sem atividade no dia')?.get('input').setValue(true)
  vi.mocked(readReport).mockRejectedValueOnce(networkError)
  await view.findAll('form').find((item) => item.text().includes('Salvar rascunho'))?.trigger('submit')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe(OFFLINE_AFTER_WRITE))

  setOnline(false)
  await flushPromises()
  vi.mocked(readReport).mockResolvedValue(snapshot({ ...draft, revision: 2 }))
  setOnline(true)
  await vi.waitFor(() => expect(view.text()).toContain('Rascunho salvo.'))
  expect(view.find('[role="alert"]').exists()).toBe(false)
  expect(button('Salvar rascunho').attributes('disabled')).toBeUndefined()
})

it('troca de conta com a releitura pendente: a gravação de quem saiu não é anunciada para quem entrou', async () => {
  await open(snapshot(draft))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(closeReport).mockResolvedValue()
  let finishReread!: (value: ReturnType<typeof snapshot>) => void
  vi.mocked(readReport).mockReturnValueOnce(new Promise((resolve) => { finishReread = resolve }))
    .mockResolvedValue(snapshot(closed))
  await button('Fechar RDO').trigger('click')
  await vi.waitFor(() => expect(readReport).toHaveBeenCalledTimes(2))

  sessionMock.current.user = { id: 'outra' }
  await vi.waitFor(() => expect(view.text()).toContain('hash-demonstrativo'))
  finishReread(snapshot(closed))
  // Campo do adendo livre = a ação antiga terminou (a releitura dela ainda grava no IndexedDB antes).
  await vi.waitFor(() => expect(view.get<HTMLTextAreaElement>('textarea[maxlength="4000"]').element.disabled).toBe(false))
  expect(view.text()).not.toContain('RDO fechado.')
  // Nem a releitura antiga nem uma nova releitura anunciam a gravação da conta anterior.
  syncState.sentCount++
  await vi.waitFor(() => expect(readReport).toHaveBeenCalledTimes(4))
  await flushPromises()
  expect(view.text()).not.toContain('RDO fechado.')
})

const STALE_REREAD = 'A gravação foi confirmada. Atualize o RDO antes de continuar.'

it('releitura que ainda devolve o rascunho não anuncia o fechamento nem libera a edição', async () => {
  await open(snapshot(draft))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(closeReport).mockResolvedValue()
  await button('Fechar RDO').trigger('click')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe(STALE_REREAD))
  expect(view.text()).not.toContain('RDO fechado.')
  expect(button('Salvar rascunho').attributes('disabled')).toBeDefined()

  vi.mocked(readReport).mockResolvedValue(snapshot(closed))
  await button('Tentar carregar novamente').trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('RDO fechado.'))
})

it('rascunho salvo só é anunciado quando a releitura traz a revisão nova', async () => {
  vi.mocked(queueDraft).mockResolvedValue('sent')
  await open(snapshot(draft))
  await view.findAll('form').find((item) => item.text().includes('Salvar rascunho'))?.trigger('submit')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toBe(STALE_REREAD))
  expect(view.text()).not.toContain('Rascunho salvo.')

  vi.mocked(readReport).mockResolvedValue(snapshot({ ...draft, revision: 2 }))
  await button('Tentar carregar novamente').trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('Rascunho salvo.'))
  expect(button('Salvar rascunho').attributes('disabled')).toBeUndefined()
})

it('releitura recusada pelo servidor mantém o bloqueio e pede atualização manual', async () => {
  await open(snapshot(draft))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(closeReport).mockResolvedValue()
  vi.mocked(readReport).mockRejectedValueOnce({ code: '42501', message: 'permission denied' })
  await button('Fechar RDO').trigger('click')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text())
    .toBe('A gravação foi confirmada. Atualize o RDO antes de continuar.'))
  expect(button('Salvar rascunho').attributes('disabled')).toBeDefined()

  vi.mocked(readReport).mockResolvedValue(snapshot(closed))
  await button('Tentar carregar novamente').trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('hash-demonstrativo'))
  expect(view.text()).toContain('RDO fechado.')
  expect(view.findAll('button').some((item) => item.text() === 'Salvar rascunho')).toBe(false)
})

it('preserva o texto e a chave de idempotência do adendo após perda da resposta e sincronização', async () => {
  await open(snapshot(closed))
  const text = 'Correção DEMONSTRATIVA'
  const textarea = view.get<HTMLTextAreaElement>('textarea[maxlength="4000"]')
  const addendumForm = view.get('section form')
  await textarea.setValue(text)
  vi.mocked(addAddendum).mockRejectedValueOnce(networkError).mockResolvedValueOnce()
  await addendumForm.trigger('submit')
  await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(true))
  syncState.sentCount++
  await vi.waitFor(() => {
    expect(readReport).toHaveBeenCalledTimes(2)
    expect(textarea.element.disabled).toBe(false)
  })
  expect(textarea.element.value).toBe(text)
  vi.mocked(readReport).mockImplementation(async () => ({ ...snapshot(closed),
    addenda: [{ id: vi.mocked(addAddendum).mock.calls[0]?.[1], text, created_at: '2026-12-12T12:00:00Z' } as Addendum] }))
  await addendumForm.trigger('submit')
  await vi.waitFor(() => expect(view.text()).toContain('Adendo registrado.'))

  expect(addAddendum).toHaveBeenCalledTimes(2)
  expect(vi.mocked(addAddendum).mock.calls[1]).toEqual(vi.mocked(addAddendum).mock.calls[0])
  expect(textarea.element.value).toBe('')
})

it('troca de conta ou saída: o adendo não enviado é guardado sob o dono e volta depois do reload', async () => {
  await open(snapshot(closed))
  await view.get('textarea[maxlength="4000"]').setValue('Adendo DEMONSTRATIVO')
  await runTransitionHooks('user')
  view.unmount()
  await open(snapshot(closed))
  await vi.waitFor(() => expect(view.get<HTMLTextAreaElement>('textarea[maxlength="4000"]').element.value).toBe('Adendo DEMONSTRATIVO'))
})

it('ignora a sugestão de efetivo de um RDO anterior à véspera', async () => {
  await open({
    report: null,
    addenda: [],
    suggestedFrom: '2000-01-01',
    workforce: [{ id: 'entry', role_name: 'Equipe DEMONSTRATIVA', own_or_third: 'own', quantity: 2 }],
    equipment: [{ id: 'eq', role_name: 'Betoneira DEMONSTRATIVA', own_or_third: 'third', quantity: 1 }],
  })
  expect(view.find('input[list="rdo-workforce-roles"]').exists()).toBe(false)
  expect(view.find('input[list="rdo-equipment-names"]').exists()).toBe(false)
})

function yesterday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  const day = ['year', 'month', 'day'].map((role) => parts.find((part) => part.type === role)?.value).join('-')
  return new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
}

it('pré-preenche os equipamentos com os do RDO da véspera para confirmar', async () => {
  await open({
    report: null,
    addenda: [],
    suggestedFrom: yesterday(),
    workforce: [],
    equipment: [{ id: 'eq', role_name: 'Betoneira DEMONSTRATIVA', own_or_third: 'third', quantity: 2 }],
  })
  const field = view.get<HTMLInputElement>('input[list="rdo-equipment-names"]')
  expect(field.element.value).toBe('Betoneira DEMONSTRATIVA')
  expect(view.text()).toContain('Equipamentos copiados do RDO de')
  expect(view.text()).not.toContain('Revise o efetivo copiado')
})

it('envia equipamentos e anotações livres ao salvar o rascunho', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await open({
    ...snapshot(draft),
    equipment: [{ id: 'eq', role_name: 'Betoneira DEMONSTRATIVA', own_or_third: 'third', quantity: 2 }],
  })
  const label = view.findAll('label').find((item) => item.text().startsWith('Materiais recebidos'))
  await label?.get('textarea').setValue('Cimento DEMONSTRATIVO')
  await view.get('input[list="rdo-equipment-names"]').setValue('Gerador DEMONSTRATIVO')
  await view.findAll('form').find((item) => item.text().includes('Salvar rascunho'))?.trigger('submit')
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  expect(vi.mocked(queueDraft).mock.calls[0]?.[0]).toMatchObject({
    equipment: [{ id: 'eq', role_name: 'Gerador DEMONSTRATIVO', own_or_third: 'third', quantity: 2 }],
    materialsNote: 'Cimento DEMONSTRATIVO', visitsNote: '', occurrencesNote: '', pendingNote: '', nextDayPlan: '',
  })
})

it('carrega as anotações livres do RDO e mostra os rótulos em português', async () => {
  await open(snapshot({ ...draft, pending_note: 'Aguardando laudo DEMONSTRATIVO', next_day_plan: 'Concretar laje DEMONSTRATIVA' } as Report))
  for (const label of ['Materiais recebidos', 'Visitas', 'Ocorrências', 'Pendências', 'Plano do dia seguinte']) {
    expect(view.findAll('label').some((item) => item.text().startsWith(label))).toBe(true)
  }
  const values = view.findAll('textarea').map((item) => item.element.value)
  expect(values).toContain('Aguardando laudo DEMONSTRATIVO')
  expect(values).toContain('Concretar laje DEMONSTRATIVA')
})

const twoEquipment = {
  ...snapshot(draft),
  equipment: [
    { id: 'eq1', role_name: 'Betoneira DEMONSTRATIVA', own_or_third: 'third', quantity: 2 },
    { id: 'eq2', role_name: 'Gerador DEMONSTRATIVO', own_or_third: 'own', quantity: 1 },
  ],
} as Awaited<ReturnType<typeof readReport>>

it('troca de conta: linha incompleta fica de fora e o resto do rascunho é guardado', async () => {
  await open(twoEquipment)
  await view.findAll('input[list="rdo-equipment-names"]')[1]?.setValue('')
  await runTransitionHooks('user')
  const [op] = await db.outbox.where('user_id').equals('user').toArray()
  expect(op?.payload).toMatchObject({ equipment: [{ id: 'eq1', role_name: 'Betoneira DEMONSTRATIVA' }] })
  expect((op?.payload as { equipment: unknown[] }).equipment).toHaveLength(1)
})

it('troca de conta: dono fixado no primeiro usuário, mesmo se a tela montou antes dele (rascunho não se perde)', async () => {
  sessionMock.current.user = null
  vi.mocked(readReport).mockResolvedValue(twoEquipment)
  view = mount(DailyReportView, { props: { orgId: 'org', projectId: 'obra' }, global: { stubs: { RouterLink: true } } })
  sessionMock.current.user = { id: 'primeiro' }
  await vi.waitFor(() => expect(view.text()).toContain('Obra DEMONSTRATIVA'))
  await view.findAll('input[list="rdo-equipment-names"]')[0]?.setValue('Betoneira B DEMONSTRATIVA')
  switching.value = true
  await runTransitionHooks('primeiro')
  expect(await db.outbox.where('user_id').equals('primeiro').count()).toBe(1)
})

it('serviços e fotos do dia: escolhe o serviço, recebe a foto da linha e envia os dois ao salvar', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await open(snapshot(draft))
  const select = view.findAll('select').find((item) => item.find('option[value="node"]').exists())!
  await select.setValue('node')
  await button('Adicionar serviço').trigger('click')
  expect(view.text()).toContain('Alvenaria DEMONSTRATIVA')
  await view.get('input[placeholder^="Ex.: 3º"]').setValue('Eixo A DEMONSTRATIVO')
  view.getComponent(PhotoButton).vm.$emit('status', { kind: 'notice', text: 'Foto salva no aparelho.', photoId: 'foto-1' })
  await flushPromises()
  expect(view.get('[data-testid="rdo-fotos"]').text()).toContain('1 foto(s)')
  await view.findAll('form').find((item) => item.text().includes('Salvar rascunho'))?.trigger('submit')
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  const sent = vi.mocked(queueDraft).mock.calls[0]?.[0]
  expect(sent?.photos).toEqual(['foto-1'])
  expect(sent?.services).toMatchObject([{ wbs_node_id: 'node', node_name: 'Alvenaria DEMONSTRATIVA', note: 'Eixo A DEMONSTRATIVO' }])
})

it('serviços e fotos do RDO fechado aparecem sem botões de edição', async () => {
  await open({ ...snapshot(closed as unknown as Report),
    services: [{ id: 's1', wbs_node_id: 'node', node_name: 'Alvenaria DEMONSTRATIVA', note: null }], photos: ['f1', 'f2'] })
  expect(view.text()).toContain('Alvenaria DEMONSTRATIVA')
  expect(view.get('[data-testid="rdo-fotos"]').text()).toContain('2 foto(s)')
  expect(view.findAllComponents(PhotoButton)).toHaveLength(0)
  expect(view.findAll('button').some((item) => item.text() === 'Remover serviço')).toBe(false)
})

const save = () => view.findAll('form').find((item) => item.text().includes('Salvar rascunho'))?.trigger('submit')
const withService = { id: 's1', wbs_node_id: 'node', node_name: 'Alvenaria DEMONSTRATIVA', note: null }

it('cópia do app anterior sem as listas: não envia serviços nem fotos (o servidor preserva) e trava a seção', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await open({ report: draft, workforce: [], equipment: [], addenda: [], suggestedFrom: null })
  expect(view.text()).toContain('não estão neste aparelho')
  await view.get('select').setValue('sun')
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  const sent = vi.mocked(queueDraft).mock.calls[0]?.[0]
  expect(sent?.services).toBeUndefined()
  expect(sent?.photos).toBeUndefined()
})

it('remover o último serviço envia a lista vazia', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await open({ ...snapshot(draft), services: [withService] })
  await button('Remover serviço').trigger('click')
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  expect(vi.mocked(queueDraft).mock.calls[0]?.[0].services).toEqual([])
})

it('durante a captura não salva nem fecha; depois a foto entra', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await open({ ...snapshot(draft), services: [withService] })
  const photo = view.getComponent(PhotoButton)
  photo.vm.$emit('busy', true)
  await flushPromises()
  expect(button('Salvar rascunho').attributes('disabled')).toBeDefined()
  expect(button('Fechar RDO').attributes('disabled')).toBeDefined()
  await save()
  expect(queueDraft).not.toHaveBeenCalled()
  photo.vm.$emit('status', { kind: 'notice', text: 'ok', photoId: 'foto-1' })
  photo.vm.$emit('busy', false)
  await flushPromises()
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  expect(vi.mocked(queueDraft).mock.calls[0]?.[0].photos).toEqual(['foto-1'])
})

it('sem permissão de atualizar serviços não há botão de foto', async () => {
  vi.mocked(canSendPhotos).mockResolvedValue(false)
  const access = await import('@/features/projects/access')
  vi.spyOn(access, 'workspaceAccess').mockResolvedValue({ staff: true, edit: false, manageUsers: false })
  await open({ ...snapshot(draft), services: [withService] })
  expect(view.findAllComponents(PhotoButton)).toHaveLength(0)
  expect(view.text()).toContain('sem permissão para atualizar serviços')
})

it('a 101ª foto não é capturada: o botão trava com as vagas cheias ou reservadas', async () => {
  await open({ ...snapshot(draft), services: [withService], photos: Array.from({ length: 99 }, (_, i) => `f${i}`) })
  const photo = view.getComponent(PhotoButton)
  expect(photo.props('disabled')).toBe(false)
  photo.vm.$emit('busy', true)
  await flushPromises()
  expect(photo.props('disabled')).toBe(true)
})

it('mostra a recusa do envio de uma foto vinculada', async () => {
  await db.outbox.add({ op_id: 'foto-recusada', user_id: 'user', type: 'attachment.upload', payload: {}, org_id: 'org',
    project_id: 'obra', target_id: 'node', label: 'Foto', status: 'error', attempts: 1, next_attempt_at: 0,
    last_error: 'Serviço inativo não recebe fotos', created_at: new Date().toISOString() } as never)
  await open({ ...snapshot(draft), photos: ['foto-recusada'] })
  await vi.waitFor(() => expect(view.text()).toContain('A foto 1 foi recusada: Serviço inativo não recebe fotos'))
})

it('remover o serviço e a foto depois de salvar sem rede, sem reabrir, envia as listas vazias', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await open(snapshot(draft))
  await view.findAll('select').find((item) => item.find('option[value="node"]').exists())!.setValue('node')
  await button('Adicionar serviço').trigger('click')
  view.getComponent(PhotoButton).vm.$emit('status', { kind: 'notice', text: 'ok', photoId: 'foto-1' })
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  await flushPromises()
  await button('Desvincular').trigger('click')
  await button('Remover serviço').trigger('click')
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledTimes(2))
  expect(vi.mocked(queueDraft).mock.calls[1]?.[0]).toMatchObject({ services: [], photos: [] })
})

async function rejected(local: object) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
  await db.outbox.add({ op_id: 'recusado', user_id: 'user', type: 'daily_report.upsert_draft_sides', org_id: 'org',
    project_id: 'obra', target_id: 'rdo', label: 'RDO', status: 'error', attempts: 1, next_attempt_at: 0,
    last_error: 'conflito', created_at: new Date().toISOString(),
    payload: { id: 'rdo', revision: 1, orgId: 'org', projectId: 'obra', date, morning: null, afternoon: null,
      workableMorning: null, workableAfternoon: null, morningNote: '', afternoonNote: '', noActivity: false,
      workforce: [], equipment: [], ...local } } as never)
}
const otherService = { id: 's2', wbs_node_id: 'outro', node_name: 'Reboco DEMONSTRATIVO', note: null }
async function recover() {
  await vi.waitFor(() => expect(button('Recuperar para revisar').attributes('disabled')).toBeUndefined())
  await button('Recuperar para revisar').trigger('click')
  await vi.waitFor(() => expect(view.text()).toMatch(/evise/))
  const notice = view.text()
  await save()
  await vi.waitFor(() => expect(queueDraft).toHaveBeenCalledOnce())
  return { sent: vi.mocked(queueDraft).mock.calls[0]![0], notice }
}

it('recuperar após conflito mantém o serviço e a foto que outra pessoa salvou', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await rejected({ visitsNote: 'do aparelho', services: [{ ...withService, note: 'do aparelho' }], photos: ['f1'] })
  await open({ ...snapshot({ ...draft, revision: 2 }), services: [withService, otherService], photos: ['f1', 'f2'] })
  const { sent, notice } = await recover()
  expect(sent).toMatchObject({ revision: 2, visitsNote: 'do aparelho', photos: ['f1', 'f2'],
    services: [{ id: 's1', note: 'do aparelho' }, { id: 's2' }] })
  expect(notice).toContain('Outra pessoa salvou este RDO')
})

it('recuperar não duplica o mesmo serviço da EAP e avisa quando a soma das fotos passa do limite', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await rejected({ services: [{ ...withService, id: 'meu' }], photos: Array.from({ length: 100 }, (_, i) => `f${i}`) })
  await open({ ...snapshot({ ...draft, revision: 2 }), services: [withService], photos: ['de-outra-pessoa'] })
  const { sent, notice } = await recover()
  expect(sent.services).toMatchObject([{ id: 'meu' }])
  expect(sent.photos).toHaveLength(101)
  expect(notice).toContain('mais de 100')
})

it('recuperar rascunho sem as listas mantém as do servidor', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await rejected({})
  await open({ ...snapshot({ ...draft, revision: 2 }), services: [otherService], photos: ['f2'] })
  expect((await recover()).sent).toMatchObject({ services: [{ id: 's2' }], photos: ['f2'] })
})

it('recusa sem mudança no servidor não traz de volta o que foi removido no aparelho', async () => {
  vi.mocked(queueDraft).mockResolvedValue('queued')
  await rejected({ services: [], photos: [] })
  await open({ ...snapshot(draft), services: [withService], photos: ['f1'] })
  expect((await recover()).sent).toMatchObject({ services: [], photos: [] })
})

it('durante a captura não deixa sair da tela nem recarregar sem aviso', async () => {
  await open({ ...snapshot(draft), services: [withService] })
  expect(leaveGuard.current?.()).toBe(true)
  view.getComponent(PhotoButton).vm.$emit('busy', true)
  await flushPromises()
  expect(leaveGuard.current?.()).toBe(false)
  // O aviso do navegador e a atualização do app (unsavedGuard.ts e pwa.ts) consultam este registro.
  expect(hasUnsavedEdits()).toBe(true)
  view.getComponent(PhotoButton).vm.$emit('busy', false)
  await flushPromises()
  expect(leaveGuard.current?.()).toBe(true)
})

it.each([
  ['a permissão de foto', () => vi.mocked(canSendPhotos).mockRejectedValue(new TypeError('Failed to fetch'))],
  ['a lista de serviços', () => vi.mocked(listServiceOptions).mockRejectedValue(new TypeError('Failed to fetch'))],
])('falha ao ler %s não derruba a tela do RDO e a câmera continua disponível', async (_nome, fail) => {
  fail()
  await open({ ...snapshot(draft), services: [withService] })
  expect(view.find('p.error[role="alert"]').exists()).toBe(false)
  expect(view.findAllComponents(PhotoButton)).toHaveLength(1)
  expect(button('Salvar rascunho').exists()).toBe(true)
})
