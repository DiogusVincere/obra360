<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { portalStorage } from '../storage'

const props = defineProps<{
  attachmentId: string
  alt: string
  eager?: boolean
  /** Capa da obra: espera o pedido antecipado deste escopo (COVER_LIST ou o id da obra) em vez de pedir de novo. */
  coverScope?: string
}>()

const src = ref<string | null>(null)
const failed = ref(false)
let active = true
let retried = false

async function load(forceRefresh = false) {
  failed.value = false
  if (!forceRefresh) retried = false
  try {
    const url = await portalStorage.getPhotoSignedUrl(props.attachmentId, 'thumb', { forceRefresh, coverScope: props.coverScope })
    if (active) src.value = url
  } catch {
    if (active) {
      src.value = null
      failed.value = true
    }
  }
}

function handleError() {
  if (!retried) {
    retried = true
    void load(true)
    return
  }
  src.value = null
  failed.value = true
}

watch(() => props.attachmentId, () => {
  src.value = null
  void load(false)
}, { immediate: true })

onBeforeUnmount(() => {
  active = false
})
</script>

<template>
  <img
    v-if="src"
    :src="src"
    :alt="alt"
    class="portal-photo-thumb"
    width="480"
    height="360"
    :loading="eager ? 'eager' : 'lazy'"
    :fetchpriority="eager ? 'high' : undefined"
    decoding="async"
    @error="handleError"
  >
  <span
    v-else-if="failed"
    class="portal-meta"
    style="padding: 8px; text-align: center"
  >
    Miniatura indisponível
  </span>
  <span
    v-else
    class="sr-only"
  >
    Carregando miniatura…
  </span>
</template>
