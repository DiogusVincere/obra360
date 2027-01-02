<script setup lang="ts">
// "Foto do serviço X" em 3 toques (AGENTS.md §6): este botão → disparo da câmera → confirmar.
import { READ_ONLY_REASON, readOnlyOffline } from '@/features/offline/readOnlyMode'
import { ref } from 'vue'
import { useCapture, type CaptureStatus } from './useCapture'

// hiddenWork: serviço oculto. A foto sai como foto de serviço oculto (com o original), que é a que vale na FVS; pede o local.
const props = defineProps<{ orgId: string; projectId: string; nodeId: string; nodeName: string; canChooseVisibility?: boolean; description?: string; disabled?: boolean; hiddenWork?: boolean }>()
// busy avisa a tela enquanto a foto é preparada, para ela não salvar, fechar ou trocar de dia no meio.
const emit = defineEmits<{ status: [CaptureStatus]; busy: [boolean] }>()
const input = ref<HTMLInputElement | null>(null)
// Padrão: oculta do cliente. Só quem gerencia pode marcar (igual ao painel do serviço).
const visible = ref(false)
const location = ref('')
const { working, capture } = useCapture()

async function onFile(event: Event) {
  const target = event.target as HTMLInputElement
  emit('busy', true)
  try {
    const status = await capture(target.files?.[0], { orgId: props.orgId, projectId: props.projectId,
      nodeId: props.nodeId, nodeName: props.nodeName, description: props.description, visible: !!props.canChooseVisibility && visible.value,
      ...(props.hiddenWork ? { hiddenWork: true, locationText: location.value } : {}) })
    target.value = ''
    visible.value = false // cada foto começa oculta do cliente; marcar de novo é um gesto deliberado
    if (status) emit('status', status)
  } finally {
    emit('busy', false)
  }
}
</script>

<template>
  <span class="photo-group">
    <label
      v-if="hiddenWork"
      class="photo-location"
    >
      Local (pavimento, cômodo, elemento) — obrigatório em serviço oculto
      <span class="sr-only">: {{ nodeName }}</span>
      <input
        v-model="location"
        type="text"
        maxlength="200"
        required
        aria-required="true"
        :disabled="readOnlyOffline"
      >
    </label>
    <label
      v-if="canChooseVisibility"
      class="check photo-visible"
    >
      <input
        v-model="visible"
        type="checkbox"
        :disabled="readOnlyOffline"
      >
      Foto visível ao cliente
      <span class="sr-only">: {{ nodeName }}</span>
    </label>
    <button
      type="button"
      class="button-secondary photo-button"
      :disabled="working || disabled || readOnlyOffline || (hiddenWork && !location.trim())"
      :title="readOnlyOffline ? READ_ONLY_REASON : undefined"
      :aria-label="working ? `Salvando foto de ${nodeName}` : `Tirar foto${hiddenWork ? ' de serviço oculto' : ''} de ${nodeName}`"
      @click="input?.click()"
    >
      {{ working ? 'Salvando…' : 'Foto' }}
    </button>
    <input
      ref="input"
      type="file"
      accept="image/jpeg,image/webp"
      capture="environment"
      hidden
      :data-testid="`foto-rapida-${nodeId}`"
      @change="onFile"
    >
  </span>
</template>

<style scoped>
.photo-group { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.75rem 1rem; }
.photo-visible { margin: 0; font-size: 0.9375rem; min-height: 2.75rem; display: inline-flex; align-items: center; gap: 0.375rem; }
.photo-visible input { width: 1.25rem; height: 1.25rem; }
.photo-location { display: grid; gap: 0.25rem; font-size: 0.9375rem; flex-basis: 100%; }
.photo-location input { min-height: 2.75rem; }
.photo-button { min-height: 2.75rem; padding-inline: 0.875rem; }
</style>
