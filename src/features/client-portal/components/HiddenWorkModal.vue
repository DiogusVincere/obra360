<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { trapFocusKeydown } from '../focusTrap'
import { lockScroll } from '../scrollLock'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const dialogRef = ref<HTMLElement | null>(null)
const closeBtnRef = ref<HTMLButtonElement | null>(null)
let opener: HTMLElement | null = null
let releaseScroll: (() => void) | null = null

function handleKeydown(event: KeyboardEvent) {
  if (!props.open) return
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
    return
  }
  if (dialogRef.value) trapFocusKeydown(event, dialogRef.value)
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
      document.addEventListener('keydown', handleKeydown)
      releaseScroll ??= lockScroll()
      await nextTick()
      closeBtnRef.value?.focus()
    } else {
      document.removeEventListener('keydown', handleKeydown)
      releaseScroll?.()
      releaseScroll = null
      const returnFocusTo = opener
      opener = null
      await nextTick()
      if (!props.open && returnFocusTo && document.contains(returnFocusTo)) returnFocusTo.focus()
    }
  },
)

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeydown)
  releaseScroll?.()
  releaseScroll = null
})
</script>

<template>
  <div
    v-if="open"
    ref="dialogRef"
    class="portal-modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-labelledby="hidden-work-modal-title"
    @click.self="emit('close')"
  >
    <div class="portal-modal-card portal-modal-card--narrow">
      <div class="portal-modal-header">
        <h2
          id="hidden-work-modal-title"
          class="portal-section-title"
        >
          O que é um serviço oculto?
        </h2>
        <button
          ref="closeBtnRef"
          type="button"
          class="portal-modal-close"
          aria-label="Fechar explicação"
          @click="emit('close')"
        >
          ✕
        </button>
      </div>
      <div class="portal-modal-body">
        <p style="margin: 0">
          <strong>Serviços ocultos</strong> são etapas importantes da construção que ficam dentro das paredes,
          pisos ou da estrutura depois que a obra avança — como fundações, ferragens, tubulações de água e
          esgoto, eletrodutos e impermeabilização.
        </p>
        <p style="margin: 0">
          Essas fotos ficam guardadas e organizadas por local para ajudar você em futuras manutenções ou reformas,
          evitando furos acidentais e registrando o que foi executado antes do fechamento.
        </p>
        <p class="portal-meta">
          O registro fotográfico apoia o histórico da obra; a responsabilidade técnica pela execução permanece
          com o profissional habilitado.
        </p>
        <div
          class="portal-modal-actions"
          style="justify-content: flex-end; margin-top: 6px"
        >
          <button
            type="button"
            class="portal-btn-primary"
            @click="emit('close')"
          >
            Entendi
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
