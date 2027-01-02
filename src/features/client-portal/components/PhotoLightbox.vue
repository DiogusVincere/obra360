<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { PortalPhotoItem } from '../api'
import { trapFocusKeydown } from '../focusTrap'
import { formatTimestampDateTime, photoAltText } from '../labels'
import { lockScroll } from '../scrollLock'
import { portalStorage } from '../storage'
import PortalBadge from './PortalBadge.vue'

const props = defineProps<{
  photos: PortalPhotoItem[]
  index: number
  open: boolean
}>()

const emit = defineEmits<{
  close: []
  'update:index': [value: number]
}>()

const dialogRef = ref<HTMLElement | null>(null)
const closeBtnRef = ref<HTMLButtonElement | null>(null)
const displayUrl = ref<string | null>(null)
const loadingUrl = ref(false)
const loadError = ref('')
const downloading = ref(false)
let loadSeq = 0
let retried = false
let opener: HTMLElement | null = null
let releaseScroll: (() => void) | null = null
// Foto na tela, pelo id: a lista relida (volta à aba) pode mudar a posição dela.
let shownId: string | null = null

const current = computed(() => props.photos[props.index] ?? null)
const hasMultiple = computed(() => props.photos.length > 1)
const titleText = computed(() => current.value?.description?.trim() || current.value?.service_name || 'Registro fotográfico')
const metaText = computed(() => {
  const ph = current.value
  if (!ph) return ''
  const parts = [
    ph.group_name ? `${ph.group_name} › ${ph.service_name}` : ph.service_name,
    ph.location_text?.trim(),
    formatTimestampDateTime(ph.captured_at ?? ph.uploaded_at),
  ].filter((part): part is string => !!part)
  return parts.join(' · ')
})

async function loadDisplay(forceRefresh = false) {
  const ph = current.value
  if (!props.open || !ph) {
    displayUrl.value = null
    return
  }
  const req = ++loadSeq
  loadingUrl.value = true
  loadError.value = ''
  if (!forceRefresh) retried = false
  try {
    const url = await portalStorage.getPhotoSignedUrl(ph.attachment_id, 'display', { forceRefresh })
    if (req !== loadSeq) return
    displayUrl.value = url
  } catch {
    if (req !== loadSeq) return
    displayUrl.value = null
    loadError.value = 'Não foi possível carregar esta foto agora.'
  } finally {
    if (req === loadSeq) loadingUrl.value = false
  }
}

function handleImageError() {
  if (!retried) {
    retried = true
    void loadDisplay(true)
    return
  }
  displayUrl.value = null
  loadError.value = 'O link temporário da foto expirou. Tente recarregar.'
}

function step(delta: -1 | 1) {
  if (!hasMultiple.value) return
  const next = (props.index + delta + props.photos.length) % props.photos.length
  emit('update:index', next)
}

async function downloadPhoto() {
  const ph = current.value
  if (!ph || downloading.value) return
  downloading.value = true
  loadError.value = ''
  try {
    const url = await portalStorage.getPhotoSignedUrl(ph.attachment_id, 'display', { download: true, forceRefresh: true })
    window.location.assign(url)
  } catch {
    loadError.value = 'Não foi possível baixar a foto agora. Tente novamente.'
  } finally {
    downloading.value = false
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (!props.open) return
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
    return
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    step(-1)
    return
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    step(1)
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
      void loadDisplay(false)
      await nextTick()
      closeBtnRef.value?.focus()
    } else {
      document.removeEventListener('keydown', handleKeydown)
      releaseScroll?.()
      releaseScroll = null
      displayUrl.value = null
      loadError.value = ''
      const returnFocusTo = opener
      opener = null
      await nextTick()
      if (!props.open && returnFocusTo && document.contains(returnFocusTo)) returnFocusTo.focus()
    }
  },
)

watch(() => [props.open, props.index], () => {
  shownId = props.open ? current.value?.attachment_id ?? null : null
}, { immediate: true })

watch(() => props.photos, (photos) => {
  if (!props.open || !shownId) return
  const at = photos.findIndex((ph) => ph.attachment_id === shownId)
  if (at === -1) emit('close')
  else if (at !== props.index) emit('update:index', at)
})

watch(() => current.value?.attachment_id, () => {
  if (props.open) void loadDisplay(false)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeydown)
  releaseScroll?.()
  releaseScroll = null
})
</script>

<template>
  <div
    v-if="open && current"
    ref="dialogRef"
    class="portal-modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-labelledby="portal-lightbox-title"
    @click.self="emit('close')"
  >
    <div class="portal-modal-card">
      <div class="portal-modal-header">
        <div>
          <h2
            id="portal-lightbox-title"
            class="portal-section-title"
          >
            {{ titleText }}
          </h2>
          <p class="portal-meta">
            {{ metaText }}
          </p>
        </div>
        <button
          ref="closeBtnRef"
          type="button"
          class="portal-modal-close"
          aria-label="Fechar visualização da foto"
          @click="emit('close')"
        >
          ✕
        </button>
      </div>

      <div class="portal-lightbox-stage">
        <button
          v-if="hasMultiple"
          type="button"
          class="portal-lightbox-nav portal-lightbox-nav--prev"
          aria-label="Foto anterior"
          @click="step(-1)"
        >
          ‹
        </button>

        <p
          v-if="loadingUrl"
          class="portal-lightbox-status"
          role="status"
        >
          Carregando foto…
        </p>
        <div
          v-else-if="loadError"
          class="portal-lightbox-status"
          role="alert"
        >
          <p style="margin: 0 0 12px">
            {{ loadError }}
          </p>
          <button
            type="button"
            class="portal-btn-secondary"
            @click="loadDisplay(true)"
          >
            Recarregar imagem
          </button>
        </div>
        <img
          v-else-if="displayUrl"
          :src="displayUrl"
          :alt="photoAltText(current)"
          decoding="async"
          @error="handleImageError"
        >

        <button
          v-if="hasMultiple"
          type="button"
          class="portal-lightbox-nav portal-lightbox-nav--next"
          aria-label="Próxima foto"
          @click="step(1)"
        >
          ›
        </button>
      </div>

      <div class="portal-modal-body">
        <div class="portal-modal-actions">
          <PortalBadge
            v-if="current.is_hidden_work"
            label="Serviço oculto"
            variant="hidden"
          />
          <PortalBadge
            label="Sem dados de GPS"
            variant="idle"
          />
          <span
            v-if="hasMultiple"
            class="portal-meta"
          >
            Foto {{ index + 1 }} de {{ photos.length }}
          </span>
        </div>

        <p class="portal-meta">
          Por privacidade, as fotos exibidas e baixadas neste portal não contêm dados de localização (GPS).
        </p>

        <div class="portal-modal-actions">
          <button
            type="button"
            class="portal-btn-primary"
            :disabled="downloading"
            @click="downloadPhoto"
          >
            {{ downloading ? 'Preparando download…' : 'Baixar foto (sem GPS)' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
