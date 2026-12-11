<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { pendingPrompt, performUpdate, reloadBlocked } from './pwa'

type Mode = 'idle' | 'checking' | 'confirm' | 'updating'
const mode = ref<Mode>('idle')
const question = ref('')
const updateButton = ref<HTMLButtonElement | null>(null)
const confirmButton = ref<HTMLButtonElement | null>(null)

async function apply() {
  mode.value = 'updating'
  try {
    await performUpdate()
  } catch {
    mode.value = 'idle'
  }
}

async function onUpdate() {
  if (mode.value !== 'idle') return
  mode.value = 'checking'
  const message = await pendingPrompt()
  if (message === null) return apply()
  question.value = message
  mode.value = 'confirm'
  await nextTick()
  confirmButton.value?.focus()
}

function reload() {
  location.reload()
}

async function cancel() {
  if (mode.value !== 'confirm') return
  mode.value = 'idle'
  await nextTick()
  updateButton.value?.focus()
}
</script>

<template>
  <div
    :role="mode === 'confirm' ? 'alertdialog' : 'status'"
    :aria-label="mode === 'confirm' ? 'Confirmar atualização' : undefined"
    :aria-describedby="mode === 'confirm' ? 'update-banner-question' : undefined"
    class="update-banner"
    @keydown.esc="cancel"
  >
    <template v-if="mode === 'confirm'">
      <span id="update-banner-question">{{ question }}</span>
      <button
        ref="confirmButton"
        type="button"
        @click="apply"
      >
        Atualizar agora
      </button>
      <button
        type="button"
        class="secondary"
        @click="cancel"
      >
        Cancelar
      </button>
    </template>
    <template v-else-if="reloadBlocked">
      <span>O app foi atualizado em outra aba. Salve o que está editando e toque em Recarregar.</span>
      <button
        type="button"
        @click="reload"
      >
        Recarregar
      </button>
    </template>
    <template v-else>
      <span>Nova versão disponível</span>
      <button
        ref="updateButton"
        type="button"
        :disabled="mode !== 'idle'"
        :aria-busy="mode !== 'idle'"
        @click="onUpdate"
      >
        Atualizar
      </button>
    </template>
  </div>
</template>

<style scoped>
.update-banner { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: center; padding: 8px 12px;
  background: #1b4332; color: #fff; }
.update-banner button { min-height: 44px; padding: 0 16px; border: 1px solid #fff; border-radius: 6px;
  background: #fff; color: #1b4332; font: inherit; font-weight: 600; cursor: pointer; }
.update-banner button.secondary { background: transparent; color: #fff; }
.update-banner button:disabled { opacity: 0.7; cursor: progress; }
</style>
