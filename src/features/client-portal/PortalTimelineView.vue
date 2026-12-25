<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { listPortalUpdates, type PortalUpdateItem } from './api'
import PortalAcknowledgment from './components/PortalAcknowledgment.vue'
import PortalBadge from './components/PortalBadge.vue'
import { PORTAL_PROJECT_KEY } from './context'
import { formatTimestampDate, updateTypeDisplay, type ProjectUpdateType } from './labels'
import { loadMoreStable, readFromStart } from './paging'

const PAGE_SIZE = 15

const ctx = inject(PORTAL_PROJECT_KEY)
if (!ctx) throw new Error('PortalTimelineView exige PortalProjectLayout')

const project = ctx.project
const activeType = ref<ProjectUpdateType | 'all'>('all')
const updates = ref<PortalUpdateItem[]>([])
const totalCount = ref(0)
const loading = ref(true)
const loadingMore = ref(false)
const error = ref('')
let loadSeq = 0

const filters: Array<{ key: ProjectUpdateType | 'all'; label: string }> = [
  { key: 'all', label: 'Todas' },
  { key: 'validation', label: 'Conferências' },
  { key: 'progress', label: 'Avanço' },
  { key: 'photos', label: 'Fotos' },
  { key: 'document', label: 'Documentos' },
  { key: 'schedule', label: 'Prazos' },
  { key: 'issue', label: 'Atenção' },
]

const hasMore = computed(() => updates.value.length < totalCount.value)

/** `keep`: atualização da mesma lista (volta à aba): relê do início a quantidade que já estava carregada. */
async function fetchUpdates(append = false, keep = false) {
  const projectId = project.value?.project_id
  if (!projectId) return
  const req = ++loadSeq
  if (append) loadingMore.value = true
  else {
    loading.value = true
    error.value = ''
  }
  try {
    const fetchPage = (offset: number) => listPortalUpdates({
      projectId,
      type: activeType.value === 'all' ? null : activeType.value,
      limit: PAGE_SIZE,
      offset,
    })
    const page = append
      ? await loadMoreStable({ current: updates.value, knownTotal: totalCount.value, pageSize: PAGE_SIZE, key: (u) => u.id, fetchPage })
      : await readFromStart({ target: keep ? Math.max(PAGE_SIZE, updates.value.length) : PAGE_SIZE, pageSize: PAGE_SIZE,
        key: (u) => u.id, fetchPage })
    if (req !== loadSeq) return
    updates.value = page.items
    totalCount.value = page.totalCount
  } catch {
    if (req !== loadSeq) return
    error.value = 'Não foi possível carregar as atualizações agora. Verifique sua internet e tente novamente.'
  } finally {
    if (req === loadSeq) {
      loading.value = false
      loadingMore.value = false
    }
  }
}

// O layout recarrega `project` ao trocar de aba e ao voltar à aba do navegador: a linha do tempo acompanha.
watch(
  project,
  (current, previous) => {
    if (current?.project_id) void fetchUpdates(false, current.project_id === previous?.project_id)
  },
  { immediate: true },
)

function selectFilter(key: ProjectUpdateType | 'all') {
  activeType.value = key
  void fetchUpdates(false)
}
</script>

<template>
  <section
    v-if="project"
    aria-labelledby="portal-timeline-title"
  >
    <h1
      id="portal-timeline-title"
      class="portal-page-title"
    >
      Linha do tempo
    </h1>
    <p class="portal-page-lead">
      Atualizações publicadas pelo responsável técnico da obra em ordem cronológica.
    </p>

    <div
      class="portal-chips-row"
      role="group"
      aria-label="Filtrar linha do tempo por tipo"
    >
      <button
        v-for="filter in filters"
        :key="filter.key"
        type="button"
        class="portal-chip"
        :aria-pressed="activeType === filter.key"
        @click="selectFilter(filter.key)"
      >
        {{ filter.label }}
      </button>
    </div>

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
        @click="fetchUpdates(false)"
      >
        Tentar novamente
      </button>
    </div>

    <div
      v-else-if="loading"
      class="portal-card"
      role="status"
    >
      <p
        class="portal-meta"
        style="margin: 0"
      >
        Carregando atualizações publicadas…
      </p>
    </div>

    <div
      v-else-if="updates.length === 0"
      class="portal-card"
    >
      <p
        class="portal-meta"
        style="margin: 0"
      >
        {{
          activeType === 'all'
            ? 'Nenhuma atualização foi publicada nesta obra até o momento.'
            : 'Nenhuma atualização publicada nesta categoria.'
        }}
      </p>
    </div>

    <template v-else>
      <article
        v-for="item in updates"
        :key="item.id"
        class="portal-card"
      >
        <div
          class="portal-row-between"
          style="margin-bottom: 8px"
        >
          <PortalBadge
            :label="updateTypeDisplay(item.type).label"
            :variant="updateTypeDisplay(item.type).variant"
          />
          <span class="portal-meta">
            {{ formatTimestampDate(item.published_at) }}
            <template v-if="item.author_name">
              · Publicado por {{ item.author_name }}
            </template>
          </span>
        </div>

        <h2 style="font-size: 1.05rem; margin: 0 0 6px">
          {{ item.title }}
        </h2>

        <p class="portal-update-body">
          {{ item.body }}
        </p>

        <p
          v-if="item.wbs_node_id && item.wbs_node_name"
          class="portal-meta"
          style="margin-top: 10px"
        >
          <strong>Etapa relacionada:</strong>
          <RouterLink
            :to="{ path: `/portal/obras/${project.project_id}/fotos`, query: { servico: item.wbs_node_id } }"
            class="portal-link-action"
            style="margin-left: 6px"
          >
            {{ item.wbs_node_name }}
          </RouterLink>
        </p>
        <PortalAcknowledgment
          :project-id="project.project_id"
          :update="item"
        />
      </article>

      <div
        v-if="hasMore"
        class="portal-pagination"
      >
        <button
          type="button"
          class="portal-btn-secondary"
          :disabled="loadingMore"
          @click="fetchUpdates(true)"
        >
          {{ loadingMore ? 'Carregando…' : 'Carregar mais atualizações' }}
        </button>
      </div>
    </template>
  </section>
</template>
