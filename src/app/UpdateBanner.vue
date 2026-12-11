<script setup lang="ts">
import { requestUpdate } from './pwa'
</script>

<template>
  <div
    role="status"
    class="update-banner"
  >
    <span>Nova versão disponível</span>
    <button
      type="button"
      @click="requestUpdate()"
    >
      Atualizar
    </button>
  </div>
</template>

<style scoped>
.update-banner { display: flex; gap: 12px; align-items: center; justify-content: center; padding: 8px 12px;
  background: #1b4332; color: #fff; }
.update-banner button { min-height: 44px; padding: 0 16px; border: 1px solid #fff; border-radius: 6px;
  background: #fff; color: #1b4332; font: inherit; font-weight: 600; cursor: pointer; }
</style>
