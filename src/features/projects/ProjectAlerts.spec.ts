import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import type { Tables } from '@/shared/types/database'
import ProjectAlerts from './ProjectAlerts.vue'

const indicators = (over: Partial<Tables<'project_indicators'>>) => ({
  organization_id: 'org', project_id: 'obra', missing_execution_responsibility: false, permit_expired: false,
  permit_expiring: false, closure_reminder: false, ...over,
}) as Tables<'project_indicators'>

it('não mostra lista vazia quando não há alerta', () => {
  expect(mount(ProjectAlerts, { props: { indicators: indicators({}) } }).find('ul').exists()).toBe(false)
  expect(mount(ProjectAlerts, { props: { indicators: null } }).find('ul').exists()).toBe(false)
})

it('mostra alvará vencido e falta de ART como itens da lista de aviso', () => {
  const wrapper = mount(ProjectAlerts, {
    props: { indicators: indicators({ permit_expired: true, missing_execution_responsibility: true }) },
  })
  const items = wrapper.findAll('ul.warning li').map((li) => li.text())
  expect(items).toHaveLength(2)
  expect(items[0]).toContain('ART/RRT/TRT')
  expect(items[1]).toBe('Alvará: validade informada já passou. Confirme a renovação.')
})

it('alvará vencendo aparece sozinho', () => {
  const wrapper = mount(ProjectAlerts, { props: { indicators: indicators({ permit_expiring: true }) } })
  expect(wrapper.findAll('li').map((li) => li.text())).toEqual(['Alvará vence em até 30 dias.'])
})
