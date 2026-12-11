import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

const requestUpdate = vi.hoisted(() => vi.fn())
vi.mock('./pwa', () => ({ requestUpdate }))

import UpdateBanner from './UpdateBanner.vue'

describe('UpdateBanner', () => {
  it('mostra o aviso acessível e chama a atualização ao tocar', async () => {
    const w = mount(UpdateBanner)
    expect(w.attributes('role')).toBe('status')
    expect(w.text()).toContain('Nova versão disponível')
    await w.get('button').trigger('click')
    expect(requestUpdate).toHaveBeenCalledTimes(1)
  })
})
