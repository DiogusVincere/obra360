<script setup lang="ts">
// A tela pedida não baixou: a atual continua aberta, e recarregar é sempre escolha da pessoa (ver loadFailure.ts).
import { loadNotice } from './loadFailure'

const reload = () => window.location.reload()
</script>

<template>
  <div
    v-if="loadNotice"
    :key="loadNotice.id"
    class="warning load-failure"
    role="alert"
  >
    <p v-if="loadNotice.online">
      Não foi possível abrir a outra tela. Esta continua aberta. Tente de novo; se não abrir, salve o que estiver fazendo
      e recarregue a página.
    </p>
    <p v-else>
      Sem internet para abrir a outra tela. Esta continua aberta, com o que você digitou. Tente de novo quando a internet
      voltar.
    </p>
    <p class="actions">
      <button
        v-if="loadNotice.online"
        type="button"
        class="link"
        @click="reload"
      >
        Recarregar a página
      </button>
      <button
        type="button"
        class="link"
        @click="loadNotice = null"
      >
        Fechar aviso
      </button>
    </p>
  </div>
</template>

<style scoped>
.load-failure { position: sticky; top: 0; z-index: 50; max-width: none; margin: 0; }
.load-failure .actions { margin-top: 0.25rem; }
</style>
