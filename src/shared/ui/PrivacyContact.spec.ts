import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import PortalFooter from '@/features/client-portal/components/PortalFooter.vue'
import PrivacyContact from './PrivacyContact.vue'

const config = vi.hoisted(() => ({ appName: 'App DEMONSTRATIVO', privacyContactEmail: '' }))
vi.mock('@/shared/config', () => ({ config }))

describe('PrivacyContact (canal do titular, US-33)', () => {
  it('com e-mail, mostra o link mailto', () => {
    const link = mount(PrivacyContact, { props: { email: 'lgpd@example.com' } }).get('a')
    expect(link.text()).toBe('lgpd@example.com')
    expect(link.attributes('href')).toBe('mailto:lgpd@example.com')
  })
  it('sem e-mail, texto neutro e nenhum contato inventado', () => {
    const view = mount(PrivacyContact, { props: { email: '' } })
    expect(view.find('a').exists()).toBe(false)
    expect(view.text()).toContain('ainda não foi divulgado')
    expect(view.text()).not.toMatch(/@/)
  })
  it.each(['', 'lgpd@example.com'])('o rodapé do portal repete o mesmo texto (%s)', (email) => {
    config.privacyContactEmail = email
    const footer = mount(PortalFooter).get('.privacy-contact')
    expect(footer.text()).toBe(mount(PrivacyContact, { props: { email } }).text())
    expect(footer.find('a').exists()).toBe(!!email)
  })
})
