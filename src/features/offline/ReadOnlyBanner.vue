<script setup lang="ts">
import { READ_ONLY_BANNER, READ_ONLY_CHECKING } from './readOnlyTexts'
import { readOnlyChecking, readOnlyIdentity, readOnlyOffline } from './readOnlyMode'
</script>

<template>
  <div
    v-if="readOnlyOffline"
    id="faixa-somente-leitura"
    class="readonly-banner"
    role="status"
    data-testid="faixa-somente-leitura"
  >
    {{ readOnlyChecking ? READ_ONLY_CHECKING : READ_ONLY_BANNER }}
    <span v-if="readOnlyIdentity?.email"> Cópia de {{ readOnlyIdentity.email }}.</span>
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
