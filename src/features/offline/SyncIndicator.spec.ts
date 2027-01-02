import 'fake-indexeddb/auto'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/features/auth/session', () => ({ useSessionStore: () => ({ user: { id: 'u1' }, ready: true }) }))

import { db } from './db'
import { enqueueAs, registerHandler, syncState } from './sync'
import SyncIndicator from './SyncIndicator.vue'

let view: ReturnType<typeof mount>
beforeEach(async () => {
  await db.outbox.clear()
  await db.files.clear()
})
afterEach(() => { view.unmount(); vi.restoreAllMocks() })

it.each([[false, 1], [true, 0]])('descartar foto com erro pergunta antes (resposta %s)', async (answer, left) => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(answer)
  const op = await enqueueAs({ type: 'attachment.upload', payload: {}, org_id: 'o', label: 'Foto: Armadura DEMONSTRATIVA' }, 'u1',
    Date.now(), {})
  await db.outbox.update(op.op_id, { status: 'error', last_error: 'Serviço inativo.' })
  view = mount(SyncIndicator, { global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('1 envio com erro'))
  await view.get('button').trigger('click')
  await view.findAll('button').find((item) => item.text() === 'Descartar')!.trigger('click')
  expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Foto: Armadura DEMONSTRATIVA'))
  expect(confirm.mock.calls[0]![0]).toContain('desvincule-a')
  await vi.waitFor(async () => expect(await db.files.count()).toBe(left))
  expect(await db.outbox.count()).toBe(left)
})

it('"Tentar de novo": o botão some com o item e o foco vai para o botão da fila', async () => {
  registerHandler('foco-ok', async () => {})
  registerHandler('foco-sem-rede', async () => { throw { code: '', message: 'TypeError: Failed to fetch' } })
  const first = await enqueueAs({ type: 'foco-ok', payload: {}, org_id: 'o', label: 'Progresso DEMONSTRATIVO' }, 'u1')
  await db.outbox.update(first.op_id, { status: 'error', last_error: 'Recusado.' })
  // Outro item segue pendente: o botão da fila continua na tela.
  await enqueueAs({ type: 'foco-sem-rede', payload: {}, org_id: 'o', label: 'Outro DEMONSTRATIVO' }, 'u1')
  view = mount(SyncIndicator, { attachTo: document.body, global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('1 envio com erro'))
  const toggle = view.findAll('button').find((b) => b.text() === 'Ver')!
  await toggle.trigger('click')
  const again = view.findAll('button').find((item) => item.text() === 'Tentar de novo')!
  ;(again.element as HTMLButtonElement).focus()
  await again.trigger('click')
  await vi.waitFor(() => expect(view.findAll('button').some((b) => b.text() === 'Tentar de novo')).toBe(false))
  await vi.waitFor(() => expect(document.activeElement).toBe(toggle.element))
})

it('item pendente que já falhou por rede mostra o motivo da última tentativa na lista', async () => {
  const op = await enqueueAs({ type: 't', payload: {}, org_id: 'o', label: 'Foto DEMONSTRATIVA' }, 'u1')
  await db.outbox.update(op.op_id, { attempts: 2, last_error: 'O envio demorou demais. Ele fica neste aparelho e será tentado de novo.' })
  view = mount(SyncIndicator, { global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('1 item salvo no aparelho'))
  await view.get('button').trigger('click')
  await vi.waitFor(() => expect(view.text()).toContain('última tentativa: O envio demorou demais'))
})

it('"Tentar de novo" que falha no aparelho mostra a mensagem em vez de sumir', async () => {
  const op = await enqueueAs({ type: 't', payload: {}, org_id: 'o', label: 'Progresso DEMONSTRATIVO' }, 'u1')
  await db.outbox.update(op.op_id, { status: 'error', last_error: 'Recusado.' })
  view = mount(SyncIndicator, { attachTo: document.body, global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('1 envio com erro'))
  await view.get('button').trigger('click')
  vi.spyOn(db, 'transaction').mockRejectedValueOnce(new DOMException('Sem espaço', 'QuotaExceededError') as never)
  const again = view.findAll('button').find((item) => item.text() === 'Tentar de novo')!
  ;(again.element as HTMLButtonElement).focus()
  await again.trigger('click')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toContain('O envio continua guardado no aparelho'))
  // O item fica na lista: o foco volta ao próprio botão, sem a espera de 2 s pela lista.
  await vi.waitFor(() => expect(document.activeElement).toBe(again.element), { timeout: 500 })
})

it('"Descartar" que falha no aparelho avisa que nada foi descartado', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const op = await enqueueAs({ type: 't', payload: {}, org_id: 'o', label: 'Progresso DEMONSTRATIVO' }, 'u1')
  await db.outbox.update(op.op_id, { status: 'error', last_error: 'Recusado.' })
  view = mount(SyncIndicator, { global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('1 envio com erro'))
  await view.get('button').trigger('click')
  vi.spyOn(db, 'transaction').mockRejectedValueOnce(new DOMException('Sem espaço', 'QuotaExceededError') as never)
  await view.findAll('button').find((item) => item.text() === 'Descartar')!.trigger('click')
  await vi.waitFor(() => expect(view.get('[role="alert"]').text()).toContain('Nada foi descartado'))
  expect(await db.outbox.count()).toBe(1)
})

it('falha ao ler o aparelho: avisa em vez de mostrar a lista vazia ou "Tudo enviado"', async () => {
  // Só a lista do usuário falha; a contagem de envios de outras pessoas segue normal.
  const where = db.outbox.where.bind(db.outbox)
  vi.spyOn(db.outbox, 'where').mockImplementation(((index: string) => index === 'user_id'
    ? { equals: () => ({ sortBy: () => Promise.reject(new Error('leitura falhou')) }) } : where(index)) as never)
  syncState.sentCount = 1
  syncState.lastSentAt = Date.now()
  view = mount(SyncIndicator, { global: { stubs: { RouterLink: true } } })
  await vi.waitFor(() => expect(view.text()).toContain('Não foi possível ler os envios guardados neste aparelho'))
  expect(view.text()).not.toContain('Tudo enviado')
  syncState.sentCount = 0
  syncState.lastSentAt = 0
})
