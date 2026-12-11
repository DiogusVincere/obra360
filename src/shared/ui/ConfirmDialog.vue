<script setup lang="ts">
// Confirmação acessível (role="alertdialog"): foco vai para "cancelar", Tab fica dentro, Esc cancela
// e o foco volta a quem abriu. Substitui window.confirm.
import { nextTick, ref, watch } from 'vue'

const uid = `confirm-${Math.random().toString(36).slice(2, 8)}`
const props = defineProps<{ open: boolean; title: string; confirmLabel: string; cancelLabel: string }>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const box = ref<HTMLElement | null>(null)
const cancelButton = ref<HTMLButtonElement | null>(null)
let opener: HTMLElement | null = null

watch(() => props.open, async (open) => {
  if (open) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    await nextTick()
    cancelButton.value?.focus()
  } else {
    if (opener?.isConnected) opener.focus()
    opener = null
  }
})

function trap(event: KeyboardEvent) {
  const items = [...(box.value?.querySelectorAll<HTMLElement>('button') ?? [])]
  if (!items.length) return
  const first = items[0]!
  const last = items[items.length - 1]!
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
}
</script>

<template>
  <div
    v-if="open"
    class="dialog-backdrop"
    @keydown.esc.stop="emit('cancel')"
    @keydown.tab="trap"
  >
    <div
      ref="box"
      class="dialog"
      role="alertdialog"
      aria-modal="true"
      :aria-labelledby="`${uid}-titulo`"
      :aria-describedby="`${uid}-texto`"
    >
      <h2 :id="`${uid}-titulo`">
        {{ title }}
      </h2>
      <div :id="`${uid}-texto`">
        <slot />
      </div>
      <div class="dialog-actions">
        <button
          ref="cancelButton"
          type="button"
          class="button-secondary"
          @click="emit('cancel')"
        >
          {{ cancelLabel }}
        </button>
        <button
          type="button"
          @click="emit('confirm')"
        >
          {{ confirmLabel }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dialog-backdrop {
  position: fixed; inset: 0; z-index: 100; display: flex; align-items: center; justify-content: center;
  padding: 1rem; background: rgb(0 0 0 / 55%);
}
.dialog {
  width: 100%; max-width: 30rem; max-height: 90vh; overflow-y: auto; padding: 1.25rem;
  color: var(--grafite); background: var(--papel); border-radius: var(--raio);
}
.dialog h2 { margin-top: 0; }
.dialog-actions { display: flex; flex-wrap: wrap; gap: 0.75rem; justify-content: flex-end; margin-top: 1.25rem; }
</style>
