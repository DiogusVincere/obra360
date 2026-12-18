<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { hasOpenLink, hasUnsavedEdits } from '@/shared/lib/unsavedEdits'
import { performUpdate, reloadBlocked, reloading, reloadPage } from './pwa'
import { countPendingOps, OPEN_LINK_MESSAGE, pendingPrompt, realCountDeps, UNSAVED_EDITS_MESSAGE } from './updatePrompt'

type Mode = 'idle' | 'checking' | 'confirm' | 'updating'
const route = useRoute()
const mode = ref<Mode>('idle')
const question = ref('')
const updateButton = ref<HTMLButtonElement | null>(null)
const confirmButton = ref<HTMLButtonElement | null>(null)
const reloadButton = ref<HTMLButtonElement | null>(null)

// Outra aba ativou a versão nova: a pergunta aberta aqui não vale mais.
watch(reloadBlocked, async () => {
  const asking = mode.value === 'confirm'
  mode.value = 'idle'
  if (!asking) return
  await nextTick()
  reloadButton.value?.focus()
})
// A recarga não aconteceu no prazo: o botão volta.
watch(reloading, async (on) => {
  if (on || mode.value !== 'updating') return
  mode.value = 'idle'
  await nextTick()
  updateButton.value?.focus()
})

async function ask(message: string) {
  question.value = message
  mode.value = 'confirm'
  await nextTick()
  confirmButton.value?.focus()
}

async function apply() {
  const discard = question.value === UNSAVED_EDITS_MESSAGE
  // Texto digitado durante a contagem ou com a pergunta dos itens pendentes aberta: ainda não foi confirmado.
  if (!discard && hasUnsavedEdits()) return ask(UNSAVED_EDITS_MESSAGE)
  mode.value = 'updating'
  try {
    await performUpdate(discard || question.value === OPEN_LINK_MESSAGE)
  } catch {
    mode.value = 'idle'
  }
}

async function onUpdate() {
  if (mode.value !== 'idle') return
  mode.value = 'checking'
  question.value = ''
  // Pela rota, não pelo endereço: o roteador aceita /Portal/obras, e ali a contagem também não pode aparecer.
  const message = await pendingPrompt({ countPending: () => countPendingOps(realCountDeps(() => route.meta.portal === true)) })
  if (reloadBlocked.value) return
  return message === null ? apply() : ask(message)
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
      <span v-if="hasOpenLink()">O app foi atualizado. Ao recarregar, abra de novo o link do relatório que você recebeu.</span>
      <span v-else>O app foi atualizado. Salve o que está editando e toque em Recarregar.</span>
      <button
        ref="reloadButton"
        type="button"
        @click="reloadPage()"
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
