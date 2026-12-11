<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { errorMessage } from '@/shared/lib/errors'
import { openRdoPdfLink, RDO_PDF_LINK_TTL_MS, rdoPdfStorage } from './pdf'

const props = defineProps<{ orgId: string; projectId: string; date: string; online: boolean }>()
const from = ref(props.date)
const to = ref(props.date)
const busy = ref(false)
const error = ref('')
type Exported = Awaited<ReturnType<typeof rdoPdfStorage.exportPeriod>> & { expiresAt: number }
const result = ref<Exported | null>(null)
// Margem para o clique não chegar ao Storage com o link já vencido.
const LINK_MARGIN_MS = 15_000
const status = computed(() => result.value
  ? 'PDF pronto. O link de download vale 5 minutos; depois disso, um novo link é gerado ao clicar.'
  : busy.value ? 'Preparando PDF…' : '')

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
    if (input.from === from.value && input.to === to.value) {
      result.value = { ...pdf, expiresAt: Date.now() + RDO_PDF_LINK_TTL_MS - LINK_MARGIN_MS }
    }
  } catch (err) {
    if (input.from === from.value && input.to === to.value) error.value = errorMessage(err)
  } finally {
    busy.value = false
  }
}

// Link vencido abriria o JSON de erro do Storage: pede um novo link para o mesmo período e segue para ele.
async function download(event: MouseEvent) {
  if (!result.value || Date.now() < result.value.expiresAt) return
  event.preventDefault()
  if (!props.online) {
    result.value = null
    error.value = 'O link de download venceu e o aparelho está sem internet. Conecte-se e gere o PDF de novo.'
    return
  }
  await generate()
  if (result.value) openRdoPdfLink(result.value.url)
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
    <p role="status">
      {{ status }}
    </p>
    <template v-if="result">
      <p>
        <a
          :href="result.url"
          rel="noreferrer"
          @click="download"
        >Baixar PDF</a>
      </p>
      <p>SHA-256 do PDF <code style="overflow-wrap: anywhere">{{ result.sha256 }}</code></p>
    </template>
  </section>
</template>
