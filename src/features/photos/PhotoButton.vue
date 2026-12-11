<script setup lang="ts">
// "Foto do serviço X" em 3 toques (AGENTS.md §6): este botão → disparo da câmera → confirmar.
import { READ_ONLY_REASON, readOnlyOffline } from '@/features/offline/readOnlyMode'
import { ref } from 'vue'
import { useCapture, type CaptureStatus } from './useCapture'

const props = defineProps<{ orgId: string; projectId: string; nodeId: string; nodeName: string }>()
const emit = defineEmits<{ status: [CaptureStatus] }>()
const input = ref<HTMLInputElement | null>(null)
const { working, capture } = useCapture()

async function onFile(event: Event) {
  const target = event.target as HTMLInputElement
  const status = await capture(target.files?.[0], { orgId: props.orgId, projectId: props.projectId,
    nodeId: props.nodeId, nodeName: props.nodeName })
  target.value = ''
  if (status) emit('status', status)
}
</script>

<template>
  <button
    type="button"
    class="button-secondary photo-button"
    :disabled="working || readOnlyOffline"
    :title="readOnlyOffline ? READ_ONLY_REASON : undefined"
    :aria-label="`Tirar foto de ${nodeName}`"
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
</template>

<style scoped>
.photo-button { min-height: 2.75rem; padding-inline: 0.875rem; }
</style>
