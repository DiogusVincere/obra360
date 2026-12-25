<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { isUuid, listPortalPhotos, type PortalPhotoItem } from './api'
import PhotoLightbox from './components/PhotoLightbox.vue'
import PortalBadge from './components/PortalBadge.vue'
import PortalPhotoThumb from './components/PortalPhotoThumb.vue'
import { PORTAL_PROJECT_KEY } from './context'
import { formatTimestampDateTime, photoAltText } from './labels'
import { loadMoreStable, readFromStart } from './paging'
import { topLevelGroups } from './snapshot'

const PAGE_SIZE = 24

const ctx = inject(PORTAL_PROJECT_KEY)
if (!ctx) throw new Error('PortalGalleryView exige PortalProjectLayout')

const route = useRoute()
const router = useRouter()
const project = ctx.project

const hiddenOnly = ref(false)
const selectedGroupId = ref<string>('all')
const selectedNodeId = ref<string | null>(null)

const photos = ref<PortalPhotoItem[]>([])
// Etapas que só aparecem pelas fotos vêm da última lista sem "Serviços ocultos": o filtro de ocultos não as tira do seletor.
const stagePhotos = ref<PortalPhotoItem[]>([])
const totalCount = ref(0)
const hiddenCount = ref(0)
const loading = ref(true)
const loadingMore = ref(false)
const error = ref('')
// Falha só do "Carregar mais": as fotos já na tela ficam, e a nova tentativa continua do mesmo ponto.
const moreError = ref('')
const filterNotice = ref('')
const lightboxOpen = ref(false)
const lightboxIndex = ref(0)
let loadSeq = 0

const groupOptions = computed(() => {
  const fromSnapshot = topLevelGroups(project.value?.published_snapshot?.nodes ?? [])
  const seen = new Map<string, string>(fromSnapshot.map((g) => [g.id, g.name]))
  // Com "Serviços ocultos" ligado, a foto exibida pode ser de uma etapa que não está no snapshot nem em stagePhotos.
  for (const ph of [...stagePhotos.value, ...photos.value]) {
    if (ph.group_id && ph.group_name && !seen.has(ph.group_id)) {
      seen.set(ph.group_id, ph.group_name)
    }
  }
  return Array.from(seen.entries()).map(([id, name]) => ({ id, name }))
})

const selectedServiceName = computed(() => {
  if (!selectedNodeId.value) return null
  const node = project.value?.published_snapshot?.nodes.find((n) => n.id === selectedNodeId.value)
  return node?.name ?? photos.value[0]?.service_name ?? 'Serviço selecionado'
})

const hasMore = computed(() => photos.value.length < totalCount.value)

/** `keep`: atualização da mesma lista (volta à aba): relê do início a quantidade que já estava carregada. */
async function fetchPhotos(append = false, keep = false) {
  const projectId = project.value?.project_id
  if (!projectId) return
  const req = ++loadSeq
  moreError.value = ''
  if (append) loadingMore.value = true
  else {
    loading.value = true
    error.value = ''
  }
  try {
    const fetchPage = (offset: number) => listPortalPhotos({
      projectId,
      hiddenOnly: hiddenOnly.value,
      groupId: selectedGroupId.value === 'all' ? null : selectedGroupId.value,
      nodeId: selectedNodeId.value,
      limit: PAGE_SIZE,
      offset,
    })
    const page = append
      ? await loadMoreStable({ current: photos.value, knownTotal: totalCount.value, pageSize: PAGE_SIZE, key: (ph) => ph.attachment_id, fetchPage })
      : await readFromStart({ target: keep ? Math.max(PAGE_SIZE, photos.value.length) : PAGE_SIZE, pageSize: PAGE_SIZE,
        key: (ph) => ph.attachment_id, fetchPage })
    if (req !== loadSeq) return
    photos.value = page.items
    totalCount.value = page.totalCount
    hiddenCount.value = page.hiddenCount
    if (!hiddenOnly.value) stagePhotos.value = page.items
    // A etapa filtrada saiu do seletor (a última foto dela foi ocultada): sem ela visível, a galeria ficaria vazia sem saída.
    if (!hiddenOnly.value && selectedGroupId.value !== 'all' && !groupOptions.value.some((g) => g.id === selectedGroupId.value)) {
      filterNotice.value = 'A etapa escolhida não tem mais fotos publicadas. Mostrando todas as etapas.'
      ctx?.announce(filterNotice.value)
      selectedGroupId.value = 'all'
      selectedNodeId.value = null
      // Com a etapa na URL, o watch da rota relê; sem ela, relê aqui.
      if (route.query.etapa || route.query.servico) void router.replace({ query: { ...route.query, etapa: undefined, servico: undefined } })
      else void fetchPhotos(false)
    }
  } catch {
    if (req !== loadSeq) return
    if (append) moreError.value = 'Não foi possível carregar mais fotos agora. Verifique sua internet e tente novamente.'
    else error.value = 'Não foi possível carregar as fotos agora. Verifique sua internet e tente novamente.'
  } finally {
    if (req === loadSeq) {
      loading.value = false
      loadingMore.value = false
    }
  }
}

// A obra recarregada (troca de aba, volta à aba do navegador) busca as fotos de novo com o filtro escolhido; só outra
// obra ou outro filtro na URL redefinem o filtro.
watch(
  [project, () => route.query.etapa, () => route.query.servico],
  ([current, etapa, servico], previous) => {
    const projectId = current?.project_id
    if (!projectId) return
    // Só outra obra apaga o aviso: o router.replace que o próprio aviso faz muda só a etapa.
    if (previous?.[0]?.project_id !== projectId) {
      filterNotice.value = ''
      stagePhotos.value = []
    }
    const sameList = !!previous && previous[0]?.project_id === projectId && previous[1] === etapa && previous[2] === servico
    if (!sameList) {
      selectedGroupId.value = typeof etapa === 'string' && isUuid(etapa) ? etapa : 'all'
      selectedNodeId.value = typeof servico === 'string' && isUuid(servico) ? servico : null
    }
    void fetchPhotos(false, sameList)
  },
  { immediate: true },
)

function toggleHiddenOnly() {
  filterNotice.value = ''
  hiddenOnly.value = !hiddenOnly.value
  ctx?.announce(hiddenOnly.value ? 'Filtro Serviços ocultos ativado.' : 'Filtro Serviços ocultos desativado.')
  void fetchPhotos(false)
}

function onGroupChange(event: Event) {
  filterNotice.value = ''
  selectedGroupId.value = (event.target as HTMLSelectElement).value
  selectedNodeId.value = null
  void fetchPhotos(false)
}

function clearServiceFilter() {
  filterNotice.value = ''
  selectedNodeId.value = null
  if (route.query.servico) {
    void router.replace({ query: { ...route.query, servico: undefined } })
  } else {
    void fetchPhotos(false)
  }
}

function openPhoto(index: number) {
  lightboxIndex.value = index
  lightboxOpen.value = true
}
</script>

<template>
  <section
    v-if="project"
    aria-labelledby="portal-gallery-title"
  >
    <h1
      id="portal-gallery-title"
      class="portal-page-title"
    >
      Galeria de fotos
    </h1>
    <p class="portal-page-lead">
      A grade usa miniaturas leves para carregar rápido no celular. Toque em qualquer foto para ampliar (sem dados de
      GPS).
    </p>

    <div class="portal-chips-row">
      <button
        type="button"
        class="portal-chip portal-chip--hidden"
        :aria-pressed="hiddenOnly"
        @click="toggleHiddenOnly"
      >
        <svg
          viewBox="0 0 24 24"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          aria-hidden="true"
        >
          <polygon points="12 2 2 7 12 12 22 7 12 2" />
          <polyline points="2 12 12 17 22 12" />
          <polyline points="2 17 12 22 22 17" />
        </svg>
        <span>Serviços ocultos ({{ hiddenCount }})</span>
      </button>

      <label
        class="sr-only"
        for="portal-gallery-group"
      >
        Filtrar fotos por etapa
      </label>
      <select
        id="portal-gallery-group"
        class="portal-filter-select"
        :value="selectedGroupId"
        aria-label="Filtrar fotos por etapa"
        @change="onGroupChange"
      >
        <option value="all">
          Todas as etapas
        </option>
        <option
          v-for="group in groupOptions"
          :key="group.id"
          :value="group.id"
        >
          {{ group.name }}
        </option>
      </select>

      <button
        type="button"
        class="portal-help-btn"
        @click="ctx.openHiddenWorkHelp()"
      >
        Entenda os serviços ocultos
      </button>
    </div>

    <div
      v-if="selectedNodeId"
      class="portal-alert portal-alert--info portal-row-between"
    >
      <span>Mostrando fotos do serviço: <strong>{{ selectedServiceName }}</strong></span>
      <button
        type="button"
        class="portal-btn-secondary"
        @click="clearServiceFilter"
      >
        Mostrar todas as fotos
      </button>
    </div>

    <div
      v-if="hiddenOnly"
      class="portal-alert portal-alert--hidden"
      role="status"
    >
      <strong>Serviços ocultos:</strong> aqui estão reunidas as fotos de etapas que ficam dentro da estrutura, paredes
      ou pisos (como fundações, ferragens, tubulações e impermeabilização). Esse registro ajuda você em futuras reformas
      e manutenções.
    </div>

    <p
      v-if="filterNotice"
      class="portal-card"
    >
      {{ filterNotice }}
    </p>
    <div
      v-if="error"
      class="portal-card"
    >
      <p
        class="portal-alert portal-alert--error"
        role="alert"
        style="margin-top: 0"
      >
        {{ error }}
      </p>
      <button
        type="button"
        class="portal-btn-primary"
        @click="fetchPhotos(false)"
      >
        Tentar novamente
      </button>
    </div>

    <div
      v-else-if="loading"
      class="portal-photo-grid"
      aria-label="Carregando fotos"
    >
      <div
        v-for="n in 4"
        :key="n"
        class="portal-card"
        style="padding: 0; overflow: hidden"
        aria-hidden="true"
      >
        <div class="portal-photo-thumb-wrap portal-skeleton" />
        <div style="padding: 10px">
          <div
            class="portal-skeleton"
            style="height: 16px; width: 80%; margin-bottom: 6px"
          />
          <div
            class="portal-skeleton"
            style="height: 14px; width: 55%"
          />
        </div>
      </div>
    </div>

    <div
      v-else-if="photos.length === 0"
      class="portal-card"
    >
      <p
        class="portal-meta"
        style="margin: 0"
      >
        {{
          hiddenOnly || selectedGroupId !== 'all' || selectedNodeId
            ? 'Nenhuma foto encontrada com os filtros selecionados.'
            : 'Nenhuma foto foi publicada nesta obra até o momento.'
        }}
      </p>
    </div>

    <template v-else>
      <div class="portal-photo-grid">
        <button
          v-for="(photo, idx) in photos"
          :key="photo.attachment_id"
          type="button"
          class="portal-photo-tile"
          @click="openPhoto(idx)"
        >
          <div class="portal-photo-thumb-wrap">
            <PortalPhotoThumb
              :attachment-id="photo.attachment_id"
              :alt="photoAltText(photo)"
            />
          </div>
          <div class="portal-photo-caption">
            <span class="portal-photo-title">
              {{ photo.description || photo.service_name }}
            </span>
            <span
              v-if="photo.location_text"
              class="portal-meta"
            >
              {{ photo.location_text }}
            </span>
            <span class="portal-meta">
              {{ formatTimestampDateTime(photo.captured_at ?? photo.uploaded_at) }}
            </span>
            <PortalBadge
              v-if="photo.is_hidden_work"
              label="Serviço oculto"
              variant="hidden"
            />
          </div>
        </button>
      </div>

      <div
        v-if="hasMore"
        class="portal-pagination"
      >
        <p
          v-if="moreError"
          class="portal-alert portal-alert--error"
          role="alert"
        >
          {{ moreError }}
        </p>
        <button
          type="button"
          class="portal-btn-secondary"
          :disabled="loadingMore"
          @click="fetchPhotos(true)"
        >
          {{ loadingMore ? 'Carregando…' : 'Carregar mais fotos' }}
        </button>
      </div>
    </template>

    <PhotoLightbox
      v-model:index="lightboxIndex"
      :photos="photos"
      :open="lightboxOpen"
      @close="lightboxOpen = false"
    />
  </section>
</template>
