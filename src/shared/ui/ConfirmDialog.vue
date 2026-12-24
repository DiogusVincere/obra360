<script lang="ts">
// Pilha de diálogos abertos (módulo): só o do topo responde ao Esc, prende o Tab, trava a rolagem do fundo
// e deixa o resto da página inerte.
import { shallowRef } from 'vue'

const stack = shallowRef<{ id: symbol; el: () => HTMLElement | null }[]>([])
let savedOverflow = ''
const inertByUs = new WeakSet<Element>()

function syncBackground() {
  const top = stack.value[stack.value.length - 1]
  const topRoot = top?.el() ?? null
  for (const child of Array.from(document.body.children)) {
    if (top && child !== topRoot) {
      if (!child.hasAttribute('inert')) { child.setAttribute('inert', ''); inertByUs.add(child) }
    } else if (inertByUs.has(child)) {
      child.removeAttribute('inert')
      inertByUs.delete(child)
    }
  }
}
function pushDialog(entry: { id: symbol; el: () => HTMLElement | null }) {
  if (!stack.value.length) { savedOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden' }
  stack.value = [...stack.value, entry]
  syncBackground()
}
function removeDialog(id: symbol) {
  stack.value = stack.value.filter((e) => e.id !== id)
  if (!stack.value.length) document.body.style.overflow = savedOverflow
  syncBackground()
}
const isTop = (id: symbol) => stack.value[stack.value.length - 1]?.id === id
</script>

<script setup lang="ts">
// Confirmação acessível (role="alertdialog"): foco inicial em "cancelar", Tab preso dentro, Esc cancela
// (com o foco em qualquer lugar), clique fora não fecha nem tira o foco e, ao fechar, o foco volta a quem abriu.
import { nextTick, onBeforeUnmount, onUpdated, ref, useId, watch } from 'vue'
import { leaving, switching } from '@/features/auth/transition'

const props = defineProps<{
  open: boolean; title: string; confirmLabel: string; cancelLabel: string
  /** Alvo estável (elemento ou seletor) para o foco quando quem abriu saiu da tela. */
  returnFocus?: HTMLElement | string | null
  /** Confirmar bloqueado (ex.: sem rede), com o id do texto que explica o motivo. */
  confirmDisabled?: boolean
  confirmDescribedby?: string
}>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const uid = useId()
const box = ref<HTMLElement | null>(null)
const cancelButton = ref<HTMLButtonElement | null>(null)
const text = ref<HTMLElement | null>(null)
const hasText = ref(false)
const entryId = Symbol('dialog')
let opener: HTMLElement | null = null
let active = false

const focusableSelector = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), '
  + 'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const focusables = () => [...(box.value?.querySelectorAll<HTMLElement>(focusableSelector) ?? [])]
  .filter((el) => !el.hidden && !el.closest('[hidden]'))

function onKeydown(event: KeyboardEvent) {
  if (!isTop(entryId)) return
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); emit('cancel'); return }
  if (event.key !== 'Tab') return
  const items = focusables()
  if (!items.length) { event.preventDefault(); box.value?.focus(); return }
  const first = items[0]!
  const last = items[items.length - 1]!
  const current = document.activeElement
  if (!box.value?.contains(current)) { event.preventDefault(); (event.shiftKey ? last : first).focus() }
  else if (event.shiftKey && (current === first || current === box.value)) { event.preventDefault(); last.focus() }
  else if (!event.shiftKey && current === last) { event.preventDefault(); first.focus() }
}

function refocusDialog() { box.value?.focus() }

function syncDescription() { hasText.value = !!text.value?.textContent?.trim() }
onUpdated(syncDescription)

async function activate() {
  if (active) return
  active = true
  // No Safari clicar num botão não lhe dá foco: o ativo é o body, sempre conectado, e o alvo de returnFocus nunca seria usado.
  const focused = document.activeElement
  opener = focused instanceof HTMLElement && focused !== document.body ? focused : null
  pushDialog({ id: entryId, el: () => box.value?.closest<HTMLElement>('.dialog-backdrop') ?? null })
  document.addEventListener('keydown', onKeydown, true)
  await nextTick()
  if (!active) return
  syncBackground()
  syncDescription()
  cancelButton.value?.focus()
}

function returnTarget(): HTMLElement | null {
  if (opener?.isConnected) return opener
  const target = typeof props.returnFocus === 'string' ? document.querySelector<HTMLElement>(props.returnFocus)
    : props.returnFocus ?? null
  if (target?.isConnected) return target
  const main = document.querySelector<HTMLElement>('main')
  if (main && !main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1')
  return main
}

function deactivate() {
  if (!active) return
  active = false
  document.removeEventListener('keydown', onKeydown, true)
  removeDialog(entryId)
  returnTarget()?.focus()
  opener = null
}

watch(() => props.open, (open) => { if (open) void activate(); else deactivate() }, { immediate: true })
// Confirmar bloqueado: o motivo mora fora do diálogo (ex.: a faixa de somente leitura), que fica inerte. O texto vem para dentro
// e acompanha a faixa enquanto o diálogo está aberto (ela passa de "verificando…" para o texto final, ou só aparece depois).
const blockedReason = ref('')
let reasonObserver: MutationObserver | null = null
const readReason = () => props.open && props.confirmDisabled && props.confirmDescribedby
  ? document.getElementById(props.confirmDescribedby)?.textContent?.trim() ?? '' : ''
watch(() => [props.open, props.confirmDisabled, props.confirmDescribedby], () => {
  reasonObserver?.disconnect()
  reasonObserver = null
  blockedReason.value = readReason()
  if (props.open && props.confirmDisabled && props.confirmDescribedby) {
    reasonObserver = new MutationObserver(() => { blockedReason.value = readReason() })
    reasonObserver.observe(document.body, { childList: true, characterData: true, subtree: true })
  }
}, { immediate: true, flush: 'post' })
onBeforeUnmount(() => reasonObserver?.disconnect())
// Troca de conta ou saída da página: a tela fica inerte, e o diálogo (que mora no body) não pode seguir segurando o teclado.
// Fecha sem confirmar.
watch(() => switching.value || leaving.value, (going) => { if (going && props.open) emit('cancel') })
onBeforeUnmount(deactivate)
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="dialog-backdrop"
      @mousedown.self.prevent
      @click.self="refocusDialog"
    >
      <div
        ref="box"
        class="dialog"
        role="alertdialog"
        aria-modal="true"
        tabindex="-1"
        :aria-labelledby="`${uid}-titulo`"
        :aria-describedby="hasText ? `${uid}-texto` : undefined"
      >
        <h2 :id="`${uid}-titulo`">
          {{ title }}
        </h2>
        <div
          :id="`${uid}-texto`"
          ref="text"
        >
          <slot />
        </div>
        <p
          v-if="blockedReason"
          :id="`${uid}-bloqueio`"
          class="dialog-block"
        >
          {{ blockedReason }}
        </p>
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
            :disabled="confirmDisabled"
            :aria-describedby="blockedReason ? `${uid}-bloqueio` : confirmDescribedby"
            @click="emit('confirm')"
          >
            {{ confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.dialog-backdrop {
  position: fixed; inset: 0; z-index: 100; display: flex; align-items: center; justify-content: center;
  padding: 1rem; overflow: hidden; overscroll-behavior: contain; background: rgb(0 0 0 / 55%);
}
.dialog {
  width: 100%; max-width: 30rem; max-height: 90vh; max-height: 90dvh; overflow-y: auto; overscroll-behavior: contain;
  padding: 1.25rem; color: var(--grafite); background: var(--papel); border-radius: var(--raio);
}
.dialog:focus { outline: none; }
.dialog h2 { margin-top: 0; }
.dialog-actions { display: flex; flex-wrap: wrap; gap: 0.75rem; justify-content: flex-end; margin-top: 1.25rem; }
/* Alvo de toque de 44 px; o anel de foco global (:focus-visible) continua valendo e contrasta com o papel. */
.dialog-actions button { min-width: 2.75rem; min-height: 2.75rem; margin-top: 0; }
</style>
