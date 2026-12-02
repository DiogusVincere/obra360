<script setup lang="ts">
import type { Tables } from '@/shared/types/database'

defineProps<{ indicators?: Tables<'project_indicators'> | null }>()
</script>

<template>
  <ul
    v-if="indicators && (indicators.missing_execution_responsibility || indicators.permit_expired || indicators.permit_expiring || indicators.closure_reminder)"
    class="warning"
  >
    <li v-if="indicators.missing_execution_responsibility">
      Nenhuma ART/RRT/TRT de execução ativa registrada. Confirme com o responsável técnico se é exigida nesta obra.
    </li>
    <li v-if="indicators.permit_expired">
      Alvará: validade informada já passou. Confirme a renovação.
    </li>
    <li v-if="indicators.permit_expiring">
      Alvará vence em até 30 dias.
    </li>
    <li v-if="indicators.closure_reminder">
      Verifique com o responsável técnico se é preciso solicitar a baixa no conselho.
    </li>
  </ul>
</template>
