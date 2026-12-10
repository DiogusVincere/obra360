<script setup lang="ts">
import { ref, watch } from 'vue'
import { errorMessage } from '@/shared/lib/errors'
import { rdoPdfStorage } from './pdf'

const props = defineProps<{ orgId: string; projectId: string; date: string; online: boolean }>()
const from = ref(props.date)
const to = ref(props.date)
const busy = ref(false)
const error = ref('')
const result = ref<Awaited<ReturnType<typeof rdoPdfStorage.exportPeriod>> | null>(null)

watch(() => props.date, (date) => { from.value = date; to.value = date })
watch([from, to], () => { result.value = null; error.value = '' })

async function generate() {
  if (busy.value || !props.online) return
  busy.value = true
  error.value = ''
  result.value = null
  const input = { orgId: props.orgId, projectId: props.projectId, from: from.value, to: to.value }
  try {
    const days = (Date.parse(input.to) - Date.parse(input.from)) / 86_400_000
    if (!(days >= 0 && days <= 30)) throw new Error('Selecione um período de até 31 dias.')
    const pdf = await rdoPdfStorage.exportPeriod(input)
    if (input.from === from.value && input.to === to.value) result.value = pdf
  } catch (err) {
    if (input.from === from.value && input.to === to.value) error.value = errorMessage(err)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="card">
    <h2>Exportar RDOs em PDF</h2>
    <form @submit.prevent="generate">
      <fieldset :disabled="busy">
        <legend>Período dos RDOs fechados</legend>
        <label>De <input
          v-model="from"
          type="date"
          :max="to || undefined"
          required
        ></label>
        <label>Até <input
          v-model="to"
          type="date"
          :min="from || undefined"
          required
        ></label>
      </fieldset>
      <button :disabled="busy || !online">
        {{ busy ? 'Preparando PDF…' : 'Gerar PDF' }}
      </button>
      <p v-if="!online">
        Conecte-se à internet para gerar o PDF.
      </p>
    </form>
    <p
      v-if="error"
      class="error"
      role="alert"
    >
      {{ error }}
    </p>
    <template v-if="result">
      <p>
        <a
          :href="result.url"
          rel="noreferrer"
        >Baixar PDF</a>
      </p>
      <p>SHA-256 do PDF <code style="overflow-wrap: anywhere">{{ result.sha256 }}</code></p>
    </template>
  </section>
</template>
