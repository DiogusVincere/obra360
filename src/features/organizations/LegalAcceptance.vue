<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { latestLegalDocuments, type LegalDocument } from './api'

const props = defineProps<{ kinds: Array<LegalDocument['kind']> }>()
const emit = defineEmits<{ change: [ids: string[] | null] }>()

const LABELS: Record<string, string> = { terms: 'Termos de uso', privacy: 'Política de privacidade', dpa: 'Acordo de tratamento de dados (DPA)' }
const docs = ref<LegalDocument[]>([])
const accepted = ref<Record<string, boolean>>({})

onMounted(async () => {
  docs.value = await latestLegalDocuments(props.kinds)
})

watch(accepted, () => {
  const all = docs.value.length === props.kinds.length && docs.value.every((d) => accepted.value[d.id])
  emit('change', all ? docs.value.map((d) => d.id) : null)
}, { deep: true })
</script>

<template>
  <fieldset class="legal">
    <legend>Documentos</legend>
    <div
      v-for="d in docs"
      :key="d.id"
      class="legal-doc"
    >
      <details>
        <summary>{{ LABELS[d.kind] }} — versão {{ d.version }}<span v-if="d.is_draft"> (rascunho)</span></summary>
        <pre>{{ d.content }}</pre>
      </details>
      <input
        :id="`aceite-${d.id}`"
        v-model="accepted[d.id]"
        type="checkbox"
      >
      <label
        :for="`aceite-${d.id}`"
        class="inline-label"
      >Li e aceito: {{ LABELS[d.kind] }}</label>
    </div>
  </fieldset>
</template>
