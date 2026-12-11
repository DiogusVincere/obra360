<script setup lang="ts">
import { READ_ONLY_BANNER, readOnlyOffline } from './readOnlyMode'
</script>

<template>
  <div
    v-if="readOnlyOffline"
    class="readonly-banner"
    role="status"
    data-testid="faixa-somente-leitura"
  >
    {{ READ_ONLY_BANNER }}
  </div>
</template>

<style scoped>
.readonly-banner {
  position: sticky;
  top: 0;
  z-index: 20;
  padding: 0.625rem 1rem;
  background: #fff4d6;
  color: #4a3500;
  border-bottom: 2px solid #b58100;
  font-weight: 600;
}
</style>
