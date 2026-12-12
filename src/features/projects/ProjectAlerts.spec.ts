import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type { Tables } from '@/shared/types/database'
import ProjectAlerts from './ProjectAlerts.vue'
import { ALERT_TEXTS } from './rules'

const indicators = (over: Partial<Tables<'project_indicators'>>) => ({
  organization_id: 'org', project_id: 'obra', missing_execution_responsibility: false, permit_expired: false,
  permit_expiring: false, closure_reminder: false, ...over,
}) as Tables<'project_indicators'>

it('não mostra lista vazia quando não há alerta', () => {
  expect(mount(ProjectAlerts, { props: { indicators: indicators({}) } }).find('ul').exists()).toBe(false)
  expect(mount(ProjectAlerts, { props: { indicators: null } }).find('ul').exists()).toBe(false)
  expect(mount(ProjectAlerts, { props: { indicators: undefined } }).find('ul').exists()).toBe(false)
  expect(mount(ProjectAlerts).find('ul').exists()).toBe(false)
})

it('mantém a região viva montada mesmo sem alertas e anuncia quando um alerta aparece', async () => {
  const wrapper = mount(ProjectAlerts, { props: { indicators: null } })
  expect(wrapper.find('[role="status"]').exists()).toBe(true)
  await wrapper.setProps({ indicators: indicators({ permit_expiring: true }) })
  expect(wrapper.find('[role="status"] li').text()).toBe(ALERT_TEXTS.permitExpiring)
})

it('mostra alvará vencido e falta de ART/RRT/TRT como itens da lista de aviso, com nome acessível', () => {
  const wrapper = mount(ProjectAlerts, {
    props: { indicators: indicators({ permit_expired: true, missing_execution_responsibility: true }) },
  })
  const items = wrapper.findAll('ul.warning li').map((li) => li.text())
  expect(items).toHaveLength(2)
  expect(items[0]).toContain('ART/RRT/TRT')
  expect(items[1]).toBe(ALERT_TEXTS.permitExpired)
  const list = wrapper.find('ul.warning')
  expect(list.attributes('role')).toBeUndefined()
  expect(list.attributes('aria-label')).toBe('Alertas da obra')
  expect(wrapper.find('[role="status"] > ul.warning').exists()).toBe(true)
})

it('alvará vencendo aparece sozinho', () => {
  const wrapper = mount(ProjectAlerts, { props: { indicators: indicators({ permit_expiring: true }) } })
  expect(wrapper.findAll('li').map((li) => li.text())).toEqual([ALERT_TEXTS.permitExpiring])
})

it('lembrete de baixa aparece sozinho e diz de qual documento é', () => {
  const wrapper = mount(ProjectAlerts, { props: { indicators: indicators({ closure_reminder: true }) } })
  expect(wrapper.findAll('li').map((li) => li.text())).toEqual([ALERT_TEXTS.closureReminder])
})
