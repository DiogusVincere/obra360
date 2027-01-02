<script setup lang="ts">
import { computed, defineAsyncComponent, provide, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { getPortalProject, type PortalProjectDetail } from './api'
import { portalLoadError, withTimeout } from './loadError'
import HiddenWorkModal from './components/HiddenWorkModal.vue'
import PortalHeader from './components/PortalHeader.vue'
import PortalNotFound from './components/PortalNotFound.vue'
import PortalProjectNav from './components/PortalProjectNav.vue'
import { PORTAL_PROJECT_KEY } from './context'
import { prefetchPortalCovers } from './storage'
import { buildBrandTheme } from './theme'
import { useRefreshOnVisible } from './useRefreshOnVisible'
import './portal.css'
// Sob demanda: o rodapé fica abaixo da dobra, e a abertura do portal tem limite de tamanho (bundle-budget.json).
const PortalFooter = defineAsyncComponent(() => import('./components/PortalFooter.vue'))

const props = defineProps<{
  projectId: string
}>()

const project = ref<PortalProjectDetail | null>(null)
const loading = ref(true)
const error = ref('')
const hiddenHelpOpen = ref(false)
const liveAnnouncement = ref('')
let loadSeq = 0

const themeStyle = computed(() => buildBrandTheme(project.value?.organization_brand_color))

function announce(message: string) {
  liveAnnouncement.value = ''
  window.setTimeout(() => {
    liveAnnouncement.value = message
  }, 30)
}

provide(PORTAL_PROJECT_KEY, {
  project: computed(() => project.value),
  openHiddenWorkHelp: () => {
    hiddenHelpOpen.value = true
  },
  announce,
})

const route = useRoute()

/** `refresh`: mesma obra já na tela; atualiza sem esconder a página e, se falhar, mantém o que já estava. */
async function load(refresh = false) {
  const req = ++loadSeq
  if (!refresh) {
    loading.value = true
    error.value = ''
    project.value = null
    // A capa (LCP do resumo) é pedida junto com os dados da obra, não depois (PERF-03).
    if (route.name === 'portal-project-summary') void prefetchPortalCovers(props.projectId)
  }
  try {
    const data = await withTimeout(getPortalProject(props.projectId))
    if (req !== loadSeq) return
    project.value = data
  } catch (e) {
    if (req !== loadSeq || (refresh && project.value)) return
    error.value = portalLoadError(e, 'a obra')
  } finally {
    if (req === loadSeq) loading.value = false
  }
}

watch(() => props.projectId, () => {
  void load()
}, { immediate: true })

// Avanço publicado pela equipe com a obra aberta: Resumo, Etapas e as outras abas leem `project`, que é recarregado
// ao trocar de aba e ao voltar à aba do navegador (as abas também recarregam as próprias listas quando ele muda).
watch(() => route.name, (name, old) => {
  if (old !== undefined && name !== old && project.value?.project_id === props.projectId) void load(true)
})
useRefreshOnVisible(() => {
  if (project.value?.project_id === props.projectId) void load(true)
})
</script>

<template>
  <div
    class="portal-root"
    :style="themeStyle"
  >
    <div :inert="hiddenHelpOpen || undefined">
      <a
        href="#portal-main-content"
        class="portal-skip-link"
      >
        Pular para o conteúdo principal
      </a>

      <PortalHeader
        :org-name="project?.organization_name"
        :logo-path="project?.organization_logo_path"
        :client-name="project?.client_name"
        :show-back="true"
      />

      <main
        id="portal-main-content"
        class="portal-main"
        tabindex="-1"
      >
        <section
          v-if="loading"
          aria-label="Carregando obra"
        >
          <p
            class="portal-page-lead"
            role="status"
          >
            Carregando informações da obra…
          </p>
          <div
            class="portal-card"
            aria-hidden="true"
          >
            <div
              class="portal-cover-box portal-skeleton"
              style="margin-bottom: 14px"
            />
            <div
              class="portal-skeleton"
              style="height: 28px; width: 60%; margin-bottom: 10px"
            />
            <div
              class="portal-skeleton"
              style="height: 16px; width: 90%"
            />
          </div>
        </section>

        <section
          v-else-if="error"
          class="portal-card portal-centered-card"
          aria-labelledby="portal-project-error-title"
        >
          <h1
            id="portal-project-error-title"
            class="portal-page-title"
          >
            Não foi possível abrir a obra
          </h1>
          <p
            class="portal-alert portal-alert--error"
            role="alert"
          >
            {{ error }}
          </p>
          <div class="portal-modal-actions">
            <button
              type="button"
              class="portal-btn-primary"
              @click="load()"
            >
              Tentar novamente
            </button>
            <RouterLink
              to="/portal/obras"
              class="portal-btn-secondary"
            >
              Voltar para minhas obras
            </RouterLink>
          </div>
        </section>

        <PortalNotFound v-else-if="!project" />

        <template v-else>
          <PortalProjectNav :project-id="project.project_id" />
          <RouterView />
          <PortalFooter />
        </template>
      </main>
    </div>

    <HiddenWorkModal
      :open="hiddenHelpOpen"
      @close="hiddenHelpOpen = false"
    />

    <div
      class="sr-only"
      aria-live="polite"
      aria-atomic="true"
    >
      {{ liveAnnouncement }}
    </div>
  </div>
</template>
