<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import {
  listPortalPhotos,
  listPortalUpdates,
  type PortalPhotoItem,
  type PortalUpdateItem,
} from './api'
import PhotoLightbox from './components/PhotoLightbox.vue'
import PortalAcknowledgment from './components/PortalAcknowledgment.vue'
import PortalBadge from './components/PortalBadge.vue'
import PortalPhotoThumb from './components/PortalPhotoThumb.vue'
import { PORTAL_PROJECT_KEY } from './context'
import {
  formatCivilDate,
  formatPercent,
  formatTimestampDate,
  formatTimestampDateTime,
  photoAltText,
  projectStatusDisplay,
  updateTypeDisplay,
} from './labels'
import { buildPortalWbsTree, summarizeSnapshotServices, topLevelGroups, unpublishedByGroup } from './snapshot'

const ctx = inject(PORTAL_PROJECT_KEY)
if (!ctx) throw new Error('PortalProjectSummaryView exige PortalProjectLayout')

const project = ctx.project
const recentPhotos = ref<PortalPhotoItem[]>([])
const totalPhotoCount = ref(0)
const latestUpdate = ref<PortalUpdateItem | null>(null)
const photosError = ref(false)
const updatesError = ref(false)
const lightboxOpen = ref(false)
const lightboxIndex = ref(0)
let loadSeq = 0

const snapshot = computed(() => project.value?.published_snapshot ?? null)
const statusInfo = computed(() =>
  project.value ? projectStatusDisplay(project.value.status, project.value.handover_on) : null,
)
const serviceSummary = computed(() => summarizeSnapshotServices(snapshot.value?.nodes ?? []))
const rootGroups = computed(() => topLevelGroups(snapshot.value?.nodes ?? []).slice(0, 4))
const unpublished = computed(() => unpublishedByGroup(buildPortalWbsTree(snapshot.value?.nodes ?? [])))

async function loadHighlights(projectId: string) {
  const req = ++loadSeq
  // Falha de uma consulta vira aviso na seção, não "nada publicado": o resto do resumo continua.
  const [photosRes, updatesRes] = await Promise.all([
    listPortalPhotos({ projectId, limit: 4, offset: 0 }).catch(() => null),
    listPortalUpdates({ projectId, limit: 1, offset: 0 }).catch(() => null),
  ])
  if (req !== loadSeq) return
  photosError.value = !photosRes
  updatesError.value = !updatesRes
  recentPhotos.value = photosRes?.items ?? []
  totalPhotoCount.value = photosRes?.totalCount ?? 0
  latestUpdate.value = updatesRes?.items[0] ?? null
}

// `project` é recarregado pelo layout ao trocar de aba e ao voltar à aba do navegador: os destaques acompanham.
watch(
  project,
  (current) => {
    if (current?.project_id) void loadHighlights(current.project_id)
  },
  { immediate: true },
)

function openPhoto(index: number) {
  lightboxIndex.value = index
  lightboxOpen.value = true
}
</script>

<template>
  <template v-if="project">
    <article class="portal-card portal-project-card">
      <div class="portal-cover-box portal-cover-box--hero">
        <PortalPhotoThumb
          v-if="project.cover_photo_id"
          :attachment-id="project.cover_photo_id"
          :alt="`Foto recente da obra ${project.project_name}`"
          :eager="true"
          :cover-scope="project.project_id"
        />
        <div
          v-else
          class="portal-cover-fallback"
        >
          <span>{{ project.organization_name }}</span>
        </div>
      </div>

      <div class="portal-project-card__body">
        <div class="portal-row-between">
          <PortalBadge
            v-if="statusInfo"
            :label="statusInfo.label"
            :variant="statusInfo.variant"
          />
          <span
            v-if="snapshot"
            class="portal-meta"
          >
            Publicado em {{ formatTimestampDate(snapshot.published_at) }}
          </span>
        </div>

        <h1 class="portal-page-title">
          {{ project.project_name }}
        </h1>

        <p
          v-if="project.address_summary || project.technical_responsible"
          class="portal-meta"
        >
          <template v-if="project.address_summary">
            {{ project.address_summary }}
          </template>
          <template v-if="project.address_summary && project.technical_responsible">
            ·
          </template>
          <template v-if="project.technical_responsible">
            Responsável técnico: {{ project.technical_responsible }}
          </template>
        </p>

        <p
          v-if="project.description"
          style="margin: 0"
        >
          {{ project.description }}
        </p>

        <div
          v-if="project.handover_on"
          class="portal-alert portal-alert--info"
          style="margin: 4px 0 0"
        >
          <strong>
            Obra entregue em {{ formatCivilDate(project.handover_on) }} — histórico disponível para consulta.
          </strong>
          Acesso somente leitura ao histórico, documentos e galeria de serviços ocultos.
          <template v-if="project.warranty_until">
            <br>
            Prazo de garantia informado pela empresa: {{ formatCivilDate(project.warranty_until) }}.
          </template>
        </div>
      </div>
    </article>

    <div class="portal-kpi-grid">
      <section
        class="portal-card"
        aria-labelledby="portal-kpi-progress"
      >
        <h2
          id="portal-kpi-progress"
          class="portal-kpi-label"
        >
          Avanço físico publicado
        </h2>

        <template v-if="snapshot && snapshot.physical !== null">
          <div class="portal-progress-row">
            <span class="portal-progress-big">{{ formatPercent(snapshot.physical) }}</span>
            <span class="portal-meta">
              Publicado em {{ formatTimestampDate(snapshot.published_at) }}
            </span>
          </div>
          <div
            class="portal-progress-track"
            role="progressbar"
            aria-label="Avanço físico publicado da obra"
            :aria-valuenow="Math.round(snapshot.physical)"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <div
              class="portal-progress-fill"
              :style="{ width: `${Math.min(100, Math.max(0, snapshot.physical))}%` }"
            />
          </div>
          <p
            class="portal-meta"
            style="margin-top: 8px"
          >
            Os percentuais exibidos refletem a última publicação feita pelo responsável técnico em
            {{ formatTimestampDate(snapshot.published_at) }} (não é cálculo provisório de campo).
          </p>
        </template>
        <p
          v-else
          class="portal-meta"
        >
          O responsável técnico ainda não publicou um retrato de avanço para esta obra.
        </p>
      </section>

      <section
        class="portal-card"
        aria-labelledby="portal-kpi-validated"
      >
        <h2
          id="portal-kpi-validated"
          class="portal-kpi-label"
        >
          Serviços conferidos pelo engenheiro
        </h2>

        <div
          v-if="snapshot && serviceSummary.total > 0"
          style="display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px 8px; margin-bottom: 12px"
        >
          <strong style="font-size: 1.5rem; color: var(--st-validated-fg)">
            {{ serviceSummary.validated }} de {{ serviceSummary.total }}
          </strong>
          <span class="portal-meta">serviços validados pelo engenheiro</span>
        </div>
        <p
          v-else
          class="portal-meta"
          style="margin-bottom: 12px"
        >
          Nenhum serviço publicado para acompanhamento até o momento.
        </p>

        <div class="portal-dates-grid">
          <div class="portal-date-pill">
            <span class="portal-date-pill__label">Início</span>
            <span class="portal-date-pill__value">
              {{ formatCivilDate(project.actual_start ?? project.planned_start) }}
            </span>
          </div>
          <div class="portal-date-pill">
            <span class="portal-date-pill__label">
              {{ project.handover_on ? 'Entrega realizada' : 'Previsão de entrega' }}
            </span>
            <span class="portal-date-pill__value">
              {{ formatCivilDate(project.handover_on ?? project.planned_end) }}
            </span>
          </div>
          <div
            v-if="project.warranty_until"
            class="portal-date-pill"
          >
            <span class="portal-date-pill__label">Prazo de garantia informado pela empresa</span>
            <span class="portal-date-pill__value">
              {{ formatCivilDate(project.warranty_until) }}
            </span>
          </div>
        </div>
      </section>
    </div>

    <section
      v-if="rootGroups.length > 0"
      aria-labelledby="portal-summary-stages-title"
    >
      <div class="portal-section-header">
        <h2
          id="portal-summary-stages-title"
          class="portal-section-title"
        >
          Resumo das etapas
        </h2>
        <RouterLink
          :to="`/portal/obras/${project.project_id}/etapas`"
          class="portal-link-action"
        >
          Ver todas as etapas →
        </RouterLink>
      </div>

      <div class="portal-card">
        <div
          v-for="group in rootGroups"
          :key="group.id"
          style="padding: 8px 0"
        >
          <div class="portal-progress-row">
            <strong>{{ group.name }}</strong>
            <span
              style="font-weight: 700; color: var(--brand-ink)"
            >
              {{ formatPercent(group.physical) }}
            </span>
          </div>
          <span
            v-if="unpublished.get(group.id)"
            class="portal-meta"
          >
            O percentual considera também serviços que ainda não aparecem aqui.
          </span>
          <div
            class="portal-progress-track"
            aria-hidden="true"
          >
            <div
              class="portal-progress-fill"
              :style="{ width: `${Math.min(100, Math.max(0, group.physical ?? 0))}%` }"
            />
          </div>
        </div>
      </div>
    </section>

    <p
      v-if="updatesError || photosError"
      class="portal-alert portal-alert--error"
      role="alert"
    >
      Não foi possível carregar {{ updatesError && photosError ? 'a última atualização e as fotos recentes'
        : updatesError ? 'a última atualização' : 'as fotos recentes' }} agora. Verifique sua internet e tente de novo
      (ao voltar para esta aba, o portal tenta outra vez).
    </p>

    <section
      v-if="latestUpdate"
      aria-labelledby="portal-summary-update-title"
    >
      <div class="portal-section-header">
        <h2
          id="portal-summary-update-title"
          class="portal-section-title"
        >
          Última atualização publicada
        </h2>
        <RouterLink
          :to="`/portal/obras/${project.project_id}/atualizacoes`"
          class="portal-link-action"
        >
          Ver linha do tempo →
        </RouterLink>
      </div>

      <article class="portal-card">
        <div
          class="portal-row-between"
          style="margin-bottom: 8px"
        >
          <PortalBadge
            :label="updateTypeDisplay(latestUpdate.type).label"
            :variant="updateTypeDisplay(latestUpdate.type).variant"
          />
          <span class="portal-meta">
            {{ formatTimestampDate(latestUpdate.published_at) }}
            <template v-if="latestUpdate.author_name">
              · {{ latestUpdate.author_name }}
            </template>
          </span>
        </div>
        <h3 style="font-size: 1.05rem; margin: 0 0 6px">
          {{ latestUpdate.title }}
        </h3>
        <p class="portal-update-body">
          {{ latestUpdate.body }}
        </p>
      </article>
    </section>

    <section
      v-if="recentPhotos.length > 0"
      aria-labelledby="portal-summary-photos-title"
    >
      <div class="portal-section-header">
        <h2
          id="portal-summary-photos-title"
          class="portal-section-title"
        >
          Fotos recentes
        </h2>
        <RouterLink
          :to="`/portal/obras/${project.project_id}/fotos`"
          class="portal-link-action"
        >
          Abrir galeria ({{ totalPhotoCount }}) →
        </RouterLink>
      </div>

      <div class="portal-photo-grid">
        <button
          v-for="(photo, idx) in recentPhotos"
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
    </section>

    <PortalAcknowledgment :project-id="project.project_id" />

    <PhotoLightbox
      v-model:index="lightboxIndex"
      :photos="recentPhotos"
      :open="lightboxOpen"
      @close="lightboxOpen = false"
    />
  </template>
</template>
