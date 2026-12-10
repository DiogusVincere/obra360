<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

const props = defineProps<{
  projectId: string
}>()

const route = useRoute()

const items = computed(() => [
  {
    name: 'portal-project-summary',
    to: `/portal/obras/${props.projectId}`,
    desktopLabel: 'Resumo',
    mobileLabel: 'Resumo',
    icon: 'home',
  },
  {
    name: 'portal-project-stages',
    to: `/portal/obras/${props.projectId}/etapas`,
    desktopLabel: 'Etapas da obra',
    mobileLabel: 'Etapas',
    icon: 'list',
  },
  {
    name: 'portal-project-photos',
    to: `/portal/obras/${props.projectId}/fotos`,
    desktopLabel: 'Galeria de fotos',
    mobileLabel: 'Fotos',
    icon: 'photos',
  },
  {
    name: 'portal-project-timeline',
    to: `/portal/obras/${props.projectId}/atualizacoes`,
    desktopLabel: 'Linha do tempo',
    mobileLabel: 'Atualizações',
    icon: 'clock',
  },
  {
    name: 'portal-project-documents',
    to: `/portal/obras/${props.projectId}/documentos`,
    desktopLabel: 'Documentos',
    mobileLabel: 'Documentos',
    icon: 'doc',
  },
])
</script>

<template>
  <nav
    class="portal-desktop-tabs"
    aria-label="Seções da obra"
  >
    <RouterLink
      v-for="item in items"
      :key="item.name"
      :to="item.to"
      class="portal-desktop-tab"
      :aria-current="route.name === item.name ? 'page' : undefined"
    >
      {{ item.desktopLabel }}
    </RouterLink>
  </nav>

  <nav
    class="portal-bottom-nav"
    aria-label="Seções da obra (navegação móvel)"
  >
    <RouterLink
      v-for="item in items"
      :key="`m-${item.name}`"
      :to="item.to"
      class="portal-bottom-nav__item"
      :aria-current="route.name === item.name ? 'page' : undefined"
    >
      <svg
        v-if="item.icon === 'home'"
        viewBox="0 0 24 24"
        width="22"
        height="22"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M3 10.5L12 3l9 7.5" />
        <path d="M5 9.5V20h14V9.5" />
      </svg>
      <svg
        v-else-if="item.icon === 'list'"
        viewBox="0 0 24 24"
        width="22"
        height="22"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
      </svg>
      <svg
        v-else-if="item.icon === 'photos'"
        viewBox="0 0 24 24"
        width="22"
        height="22"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <rect
          x="3"
          y="5"
          width="18"
          height="14"
          rx="2"
        />
        <circle
          cx="8.5"
          cy="10.5"
          r="1.5"
        />
        <path d="M21 15l-5-5L5 19" />
      </svg>
      <svg
        v-else-if="item.icon === 'clock'"
        viewBox="0 0 24 24"
        width="22"
        height="22"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M12 8v4l3 3" />
        <circle
          cx="12"
          cy="12"
          r="9"
        />
      </svg>
      <svg
        v-else
        viewBox="0 0 24 24"
        width="22"
        height="22"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6M8 13h8M8 17h5" />
      </svg>
      <span>{{ item.mobileLabel }}</span>
    </RouterLink>
  </nav>
</template>
