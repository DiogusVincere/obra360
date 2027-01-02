import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'

const working = ref(false)
const capture = vi.fn(async () => ({ kind: 'notice', text: 'Foto enviada.' }))
vi.mock('./useCapture', () => ({ useCapture: () => ({ working, capture }) }))

import PhotoButton from './PhotoButton.vue'

const props = { orgId: 'o', projectId: 'p', nodeId: 'n', nodeName: 'Reboco', canChooseVisibility: true }

describe('PhotoButton', () => {
  it('rotula o botão com o serviço e acompanha o estado de envio', async () => {
    const w = mount(PhotoButton, { props })
    expect(w.get('button').attributes('aria-label')).toBe('Tirar foto de Reboco')
    working.value = true
    await w.vm.$nextTick()
    expect(w.get('button').attributes('aria-label')).toBe('Salvando foto de Reboco')
    working.value = false
  })

  it('volta a "oculta do cliente" depois de cada foto', async () => {
    const w = mount(PhotoButton, { props })
    const box = w.get('input[type=checkbox]')
    await box.setValue(true)
    await w.get('input[type=file]').trigger('change')
    await flushPromises()
    expect(capture).toHaveBeenLastCalledWith(undefined, expect.objectContaining({ visible: true }))
    expect((box.element as HTMLInputElement).checked).toBe(false)
  })

  it('sem permissão de gerenciar, não mostra a escolha de visibilidade', () => {
    const w = mount(PhotoButton, { props: { ...props, canChooseVisibility: false } })
    expect(w.find('input[type=checkbox]').exists()).toBe(false)
  })

  it('serviço oculto (FVS e NC): pede o local e envia como foto de serviço oculto', async () => {
    const w = mount(PhotoButton, { props: { ...props, hiddenWork: true } })
    const button = w.get('button')
    expect(button.attributes('disabled')).toBeDefined()
    expect(button.attributes('aria-label')).toBe('Tirar foto de serviço oculto de Reboco')
    await w.get('input[type=text]').setValue('2º pavimento · banheiro')
    expect(button.attributes('disabled')).toBeUndefined()
    await w.get('input[type=file]').trigger('change')
    await flushPromises()
    expect(capture).toHaveBeenLastCalledWith(undefined, expect.objectContaining({ hiddenWork: true, locationText: '2º pavimento · banheiro' }))
  })
})
