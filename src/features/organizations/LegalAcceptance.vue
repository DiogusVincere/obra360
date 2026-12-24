<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import { config } from '@/shared/config'
import { errorMessage } from '@/shared/lib/errors'
import PrivacyContact from '@/shared/ui/PrivacyContact.vue'
import { latestLegalDocuments, type LegalDocument } from './api'

const props = defineProps<{ kinds: Array<LegalDocument['kind']> }>()
const emit = defineEmits<{ change: [ids: string[] | null] }>()

const LABELS: Record<string, string> = { terms: 'Termos de uso', privacy: 'Política de privacidade', dpa: 'Acordo de tratamento de dados (DPA)' }
const docs = ref<LegalDocument[]>([])
const accepted = ref<Record<string, boolean>>({})

const loadError = ref('')
// Sem os documentos o aceite não existe: a falha vira aviso com "Tentar de novo", em vez de um botão travado sem explicação.
async function load() {
  loadError.value = ''
  try {
    docs.value = await latestLegalDocuments(props.kinds)
  } catch (err) {
    loadError.value = errorMessage(err)
  }
}
onMounted(load)

const rootEl = ref<HTMLElement | null>(null)
const retryEl = ref<HTMLButtonElement | null>(null)
// O botão tocado sai da tela: o foco vai para o primeiro documento carregado, ou volta ao botão se a falha se repetir.
async function retry() {
  await load()
  await nextTick()
  const now = document.activeElement
  if (now && now !== document.body) return
  const target = loadError.value ? retryEl.value : rootEl.value?.querySelector<HTMLElement>('summary')
  target?.focus()
}

watch(accepted, () => {
  const all = docs.value.length === props.kinds.length && docs.value.every((d) => accepted.value[d.id])
  emit('change', all ? docs.value.map((d) => d.id) : null)
}, { deep: true })
</script>

<template>
  <fieldset
    ref="rootEl"
    class="legal"
  >
    <legend>Termos e privacidade</legend>
    <p class="muted">
      Leia cada documento e marque o aceite. A data e a versão aceitas ficam registradas.
    </p>
    <div role="alert">
      <p
        v-if="loadError"
        class="error"
      >
        Não foi possível carregar os documentos: {{ loadError }}
        <button
          ref="retryEl"
          type="button"
          class="link"
          @click="retry"
        >
          Tentar de novo
        </button>
      </p>
    </div>
    <div
      v-for="d in docs"
      :key="d.id"
      class="legal-doc"
    >
      <details>
        <summary>
          {{ LABELS[d.kind] }}, versão {{ d.version }}
          <span
            v-if="d.is_draft"
            class="tag tag-alerta"
          >Rascunho</span>
        </summary>
        <pre>{{ d.content }}</pre>
      </details>
      <label
        :for="`aceite-${d.id}`"
        class="check"
      >
        <input
          :id="`aceite-${d.id}`"
          v-model="accepted[d.id]"
          type="checkbox"
        >
        Li e aceito: {{ LABELS[d.kind] }}
      </label>
    </div>
    <PrivacyContact :email="config.privacyContactEmail" />
  </fieldset>
</template>
