<script setup lang="ts">
import { computed } from 'vue'
import type { Tables } from '@/shared/types/database'
import { projectAlerts } from './rules'

const props = defineProps<{ indicators?: Tables<'project_indicators'> | null }>()
const alerts = computed(() => projectAlerts(props.indicators))
</script>

<template>
  <!-- Região viva sempre montada: leitores de tela só anunciam mudanças dentro de um contêiner que já existia. -->
  <div
    role="status"
    class="project-alerts"
  >
    <ul
      v-if="alerts.length"
      class="warning"
      aria-label="Alertas da obra"
    >
      <li
        v-for="alert in alerts"
        :key="alert"
      >
        {{ alert }}
      </li>
    </ul>
  </div>
</template>
