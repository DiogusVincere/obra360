<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
import { listPortalProjects, type PortalProjectSummary } from './api'
import { portalLoadError, withTimeout } from './loadError'
import { COVER_LIST, prefetchPortalCovers } from './storage'
import PortalBadge from './components/PortalBadge.vue'
import PortalHeader from './components/PortalHeader.vue'
import PortalPhotoThumb from './components/PortalPhotoThumb.vue'
import {
  firstName,
  formatCivilDate,
  formatPercent,
  formatTimestampDate,
  projectStatusDisplay,
} from './labels'
import { buildBrandTheme } from './theme'
import { useRefreshOnVisible } from './useRefreshOnVisible'
import './portal.css'
// Sob demanda: o rodapé fica abaixo da dobra, e a abertura do portal tem limite de tamanho (bundle-budget.json).
const PortalFooter = defineAsyncComponent(() => import('./components/PortalFooter.vue'))

const projects = ref<PortalProjectSummary[]>([])
const loading = ref(true)
const error = ref('')

const primaryOrg = computed(() => projects.value[0] ?? null)
const themeStyle = computed(() => buildBrandTheme(primaryOrg.value?.organization_brand_color))
const greetingName = computed(() => firstName(primaryOrg.value?.client_name))

let loadSeq = 0

/** `refresh`: lista já na tela; obra vinculada depois aparece ao voltar à aba, sem esconder a lista. */
async function load(refresh = false) {
  const req = ++loadSeq
  if (!refresh) {
    loading.value = true
    error.value = ''
    // Capas (LCP da lista) pedidas junto com a lista de obras, não depois (PERF-03).
    void prefetchPortalCovers()
  }
  try {
    const list = await withTimeout(listPortalProjects())
    if (req !== loadSeq) return
    projects.value = list
    error.value = ''
  } catch (e) {
    if (req !== loadSeq || (refresh && projects.value.length)) return
    error.value = portalLoadError(e, 'as suas obras')
  } finally {
    if (req === loadSeq) loading.value = false
  }
}

onMounted(() => {
  void load()
})
useRefreshOnVisible(() => {
  if (!loading.value) void load(true)
})
</script>

<template>
  <div
    class="portal-root"
    :style="themeStyle"
  >
    <a
      href="#portal-main-content"
      class="portal-skip-link"
    >
      Pular para o conteúdo principal
    </a>

    <PortalHeader
      :org-name="primaryOrg?.organization_name"
      :logo-path="primaryOrg?.organization_logo_path"
      :client-name="primaryOrg?.client_name"
      :show-back="false"
    />

    <main
      id="portal-main-content"
      class="portal-main"
      tabindex="-1"
    >
      <section
        v-if="loading"
        aria-label="Carregando suas obras"
      >
        <h1 class="portal-page-title">
          Minhas obras
        </h1>
        <p
          class="portal-page-lead"
          role="status"
        >
          Carregando o andamento publicado das suas obras…
        </p>
        <div class="portal-projects-grid">
          <div
            v-for="n in 2"
            :key="n"
            class="portal-card portal-project-card"
            aria-hidden="true"
          >
            <div class="portal-cover-box portal-skeleton" />
            <div class="portal-project-card__body">
              <div
                class="portal-skeleton portal-skeleton--title"
              />
              <div
                class="portal-skeleton portal-skeleton--name"
              />
              <div
                class="portal-skeleton portal-skeleton--bar"
              />
            </div>
          </div>
        </div>
      </section>

      <section
        v-else-if="error"
        class="portal-card portal-centered-card"
        aria-labelledby="portal-list-error-title"
      >
        <h1
          id="portal-list-error-title"
          class="portal-page-title"
        >
          Não foi possível carregar suas obras
        </h1>
        <p
          class="portal-alert portal-alert--error"
          role="alert"
        >
          {{ error }}
        </p>
        <button
          type="button"
          class="portal-btn-primary"
          @click="load()"
        >
          Tentar novamente
        </button>
      </section>

      <section
        v-else-if="projects.length === 0"
        class="portal-card portal-centered-card"
        aria-labelledby="portal-empty-title"
      >
        <h1
          id="portal-empty-title"
          class="portal-page-title"
        >
          Nenhuma obra disponível
        </h1>
        <p class="portal-page-lead">
          Ainda não há obras disponíveis na sua conta. Caso acredite que isso seja um engano, fale com o responsável
          pela obra.
        </p>
      </section>

      <section
        v-else
        aria-labelledby="portal-obras-title"
      >
        <h1
          id="portal-obras-title"
          class="portal-page-title"
        >
          Olá, {{ greetingName }}
        </h1>
        <p class="portal-page-lead">
          Acompanhe o andamento publicado, fotos e documentos das suas obras.
        </p>

        <div class="portal-projects-grid">
          <article
            v-for="project in projects"
            :key="project.project_id"
            class="portal-card portal-project-card"
          >
            <div class="portal-cover-box">
              <PortalPhotoThumb
                v-if="project.cover_photo_id"
                :attachment-id="project.cover_photo_id"
                :alt="`Foto recente da obra ${project.project_name}`"
                :eager="true"
                :cover-scope="COVER_LIST"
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
                  :label="projectStatusDisplay(project.status, project.handover_on).label"
                  :variant="projectStatusDisplay(project.status, project.handover_on).variant"
                />
                <span
                  v-if="project.published_at"
                  class="portal-meta"
                >
                  Atualizado em {{ formatTimestampDate(project.published_at) }}
                </span>
              </div>

              <div>
                <h2 class="portal-project-card__name">
                  {{ project.project_name }}
                </h2>
                <p
                  v-if="project.address_summary"
                  class="portal-meta"
                >
                  {{ project.address_summary }}
                </p>
              </div>

              <div v-if="project.published_at && project.published_physical !== null">
                <div class="portal-progress-row">
                  <span class="portal-meta">Avanço físico publicado</span>
                  <strong style="color: var(--brand-ink)">
                    {{ formatPercent(project.published_physical) }}
                  </strong>
                </div>
                <div
                  class="portal-progress-track"
                  role="progressbar"
                  :aria-label="`Avanço físico publicado de ${project.project_name}`"
                  :aria-valuenow="Math.round(project.published_physical)"
                  aria-valuemin="0"
                  aria-valuemax="100"
                >
                  <div
                    class="portal-progress-fill"
                    :style="{ width: `${Math.min(100, Math.max(0, project.published_physical))}%` }"
                  />
                </div>
              </div>
              <p
                v-else
                class="portal-meta"
              >
                Avanço ainda não publicado pelo responsável técnico.
              </p>

              <p
                v-if="project.handover_on"
                class="portal-meta"
              >
                Obra entregue em {{ formatCivilDate(project.handover_on) }} — histórico disponível para consulta
              </p>
              <p
                v-else-if="project.planned_end"
                class="portal-meta"
              >
                Previsão de entrega: {{ formatCivilDate(project.planned_end) }}
              </p>

              <p
                v-if="project.warranty_until"
                class="portal-meta"
              >
                Prazo de garantia informado pela empresa: {{ formatCivilDate(project.warranty_until) }}
              </p>

              <p
                v-if="project.last_update_title"
                class="portal-meta"
              >
                <strong>Última atualização:</strong> {{ project.last_update_title }}
                <template v-if="project.last_update_published_at">
                  · {{ formatTimestampDate(project.last_update_published_at) }}
                </template>
              </p>

              <div style="margin-top: auto; padding-top: 4px">
                <RouterLink
                  :to="`/portal/obras/${project.project_id}`"
                  class="portal-btn-primary"
                >
                  Acompanhar obra
                </RouterLink>
              </div>
            </div>
          </article>
        </div>

        <PortalFooter />
      </section>
    </main>
  </div>
</template>
