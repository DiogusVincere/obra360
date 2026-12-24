import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import LegalAcceptance from './LegalAcceptance.vue'

const api = vi.hoisted(() => ({ latestLegalDocuments: vi.fn() }))
vi.mock('./api', () => api)
const config = vi.hoisted(() => ({ privacyContactEmail: '' }))
vi.mock('@/shared/config', () => ({ config }))
afterEach(() => { config.privacyContactEmail = '' })

const docs = [
  { id: 'd1', kind: 'terms', version: '1.0', is_draft: false, content: 'Texto DEMONSTRATIVO' },
  { id: 'd2', kind: 'privacy', version: '1.0', is_draft: false, content: 'Texto DEMONSTRATIVO' },
]

it('se os documentos não carregam, avisa e "Tentar de novo" traz os documentos e libera o aceite', async () => {
  api.latestLegalDocuments.mockRejectedValueOnce(new Error('sem rede'))
  api.latestLegalDocuments.mockResolvedValueOnce(docs)
  const view = mount(LegalAcceptance, { props: { kinds: ['terms', 'privacy'] } })
  await flushPromises()
  expect(view.get('div[role="alert"]').text()).toContain('Não foi possível carregar os documentos')
  expect(view.findAll('input[type="checkbox"]')).toHaveLength(0)
  await view.findAll('button').find((b) => b.text() === 'Tentar de novo')!.trigger('click')
  await flushPromises()
  expect(view.get('div[role="alert"]').text()).toBe('')
  const boxes = view.findAll('input[type="checkbox"]')
  expect(boxes).toHaveLength(2)
  for (const box of boxes) await box.setValue(true)
  expect(view.emitted('change')!.at(-1)).toEqual([['d1', 'd2']])
  view.unmount()
})

it('US-33: a tela de aceite mostra o canal do titular de dados com o e-mail da implantação', async () => {
  api.latestLegalDocuments.mockResolvedValueOnce(docs)
  config.privacyContactEmail = 'privacidade@exemplo.test'
  const view = mount(LegalAcceptance, { props: { kinds: ['terms', 'privacy'] } })
  await flushPromises()
  const link = view.get('a[href="mailto:privacidade@exemplo.test"]')
  expect(link.element.closest('p')!.textContent).toContain('Solicitações sobre seus dados pessoais (LGPD)')
  view.unmount()
})

it('"Tentar de novo" que dá certo leva o foco ao primeiro documento; se falhar de novo, volta ao botão', async () => {
  api.latestLegalDocuments.mockReset()
  api.latestLegalDocuments.mockRejectedValueOnce(new Error('sem rede'))
  api.latestLegalDocuments.mockRejectedValueOnce(new Error('sem rede'))
  api.latestLegalDocuments.mockResolvedValueOnce(docs)
  const view = mount(LegalAcceptance, { props: { kinds: ['terms', 'privacy'] }, attachTo: document.body })
  await flushPromises()
  const retry = () => view.findAll('button').find((b) => b.text() === 'Tentar de novo')!
  await retry().trigger('click')
  await flushPromises()
  expect(document.activeElement).toBe(retry().element)
  await retry().trigger('click')
  await flushPromises()
  expect(document.activeElement).toBe(view.get('summary').element)
  view.unmount()
})
