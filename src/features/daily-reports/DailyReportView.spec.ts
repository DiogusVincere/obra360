import 'fake-indexeddb/auto'
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '@/features/offline/db'
import { syncState } from '@/features/offline/sync'
import { addAddendum, closeReport, readReport, type Report } from './api'
import DailyReportView from './DailyReportView.vue'

vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }))
vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'user' } }) }))
vi.mock('@/features/projects/access', () => ({ workspaceAccess: async () => ({ staff: true, edit: true }) }))
vi.mock('./api', () => ({
  addAddendum: vi.fn(), closeReport: vi.fn(), readReport: vi.fn(),
  readProject: async () => ({ name: 'Obra DEMONSTRATIVA', status: 'in_progress', archived_at: null }),
  listReportDates: async () => [],
}))

const draft = { id: 'rdo', revision: 1, status: 'draft' } as Report
const closed = { ...draft, status: 'closed', content_hash: 'hash-demonstrativo' } as const
const snapshot = (report: Report) => ({ report, workforce: [], addenda: [], suggestedFrom: null })
const networkError = new TypeError('Failed to fetch')
let view: VueWrapper

beforeEach(async () => {
  vi.resetAllMocks()
  await db.cache.clear()
  await db.outbox.clear()
})

afterEach(() => {
  view?.unmount()
  vi.restoreAllMocks()
})

async function open(data: Awaited<ReturnType<typeof readReport>>) {
  vi.mocked(readReport).mockResolvedValue(data)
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

const OFFLINE_AFTER_WRITE = 'Gravação confirmada, mas sem internet para atualizar o RDO. A edição volta quando a conexão voltar.'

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

it('sem internet na releitura, avisa e bloqueia; ao voltar a conexão, relê sozinho e libera', async () => {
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
  vi.mocked(readReport).mockResolvedValue(snapshot(draft))
  await vi.waitFor(() => expect(view.text()).toContain('Você pode salvar o rascunho neste aparelho'))
  expect(readReport).toHaveBeenCalledTimes(2)
  setOnline(true)
  await vi.waitFor(() => expect(view.find('[role="alert"]').exists()).toBe(false))
  expect(view.text()).toContain('RDO fechado.')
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
  await addendumForm.trigger('submit')
  await vi.waitFor(() => expect(view.text()).toContain('Adendo registrado.'))

  expect(addAddendum).toHaveBeenCalledTimes(2)
  expect(vi.mocked(addAddendum).mock.calls[1]).toEqual(vi.mocked(addAddendum).mock.calls[0])
  expect(textarea.element.value).toBe('')
})

it('ignora a sugestão de efetivo de um RDO anterior à véspera', async () => {
  await open({
    report: null,
    addenda: [],
    suggestedFrom: '2000-01-01',
    workforce: [{ id: 'entry', role_name: 'Equipe DEMONSTRATIVA', own_or_third: 'own', quantity: 2 }],
  })
  expect(view.find('input[list="rdo-workforce-roles"]').exists()).toBe(false)
})
