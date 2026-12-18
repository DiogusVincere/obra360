import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import LazyRdoPdfExport from './LazyRdoPdfExport.vue'

const props = { orgId: 'org', projectId: 'obra', date: '2026-12-18', online: true }
const exporter = { default: { props: ['date'], template: '<p>Exportar {{ date }}</p>' } }

it('mostra a exportação quando o arquivo baixa', async () => {
  const view = mount(LazyRdoPdfExport, { props: { ...props, loader: async () => exporter } })
  await flushPromises()
  expect(view.text()).toBe('Exportar 2026-12-18')
})

it('arquivo que não baixa avisa e "Tentar novamente" repete o download', async () => {
  const loader = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
    .mockResolvedValue(exporter)
  const view = mount(LazyRdoPdfExport, { props: { ...props, loader } })
  await flushPromises()
  expect(view.text()).toContain('O RDO continua funcionando')
  await view.get('button').trigger('click')
  await flushPromises()
  expect(view.text()).toBe('Exportar 2026-12-18')
  expect(loader).toHaveBeenCalledTimes(2)
})
