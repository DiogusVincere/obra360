<script setup lang="ts">
import { computed } from 'vue'
import type { Tables } from '@/shared/types/database'
import { projectAlerts } from './rules'

const props = defineProps<{ indicators?: Tables<'project_indicators'> | null }>()
const alerts = computed(() => projectAlerts(props.indicators))
</script>

<template>
  <ul
    v-if="alerts.length"
    class="warning"
    role="status"
    aria-label="Alertas da obra"
  >
    <li
      v-for="alert in alerts"
      :key="alert"
    >
      {{ alert }}
    </li>
  </ul>
</template>
