<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { errorMessage } from '@/shared/lib/errors'
import { RDO_PDF_LINK_TTL_MS, rdoPdfStorage } from './pdf'

const props = defineProps<{ orgId: string; projectId: string; date: string; online: boolean }>()
const from = ref(props.date)
const to = ref(props.date)
const busy = ref(false)
const error = ref('')
type Exported = Awaited<ReturnType<typeof rdoPdfStorage.exportPeriod>> & { expiresAt: number }
const result = ref<Exported | null>(null)
const renewed = ref(false)
const downloadLink = ref<HTMLAnchorElement | null>(null)
// Margem para o clique não chegar ao Storage com o link já vencido.
const LINK_MARGIN_MS = 15_000
const ttlMinutes = Math.round(RDO_PDF_LINK_TTL_MS / 60_000)
const status = computed(() => result.value
  ? renewed.value ? 'Link renovado. Toque em Baixar PDF de novo.' : `PDF pronto. O link de download vale ${ttlMinutes} minutos; depois disso, um novo link é gerado ao clicar.`
  : busy.value ? 'Preparando PDF…' : '')
const MAX_DAYS = 30
// Mensagem do período escolhido, mostrada antes do clique e reaproveitada na geração.
const periodError = computed(() => {
  const start = Date.parse(from.value)
  const end = Date.parse(to.value)
  if (Number.isNaN(start) || Number.isNaN(end)) return 'Informe datas válidas no período.'
  if (end < start) return 'A data final não pode ser anterior à inicial.'
  if ((end - start) / 86_400_000 > MAX_DAYS) return 'Selecione um período de até 31 dias.'
  return ''
})

watch(() => props.date, (date) => { from.value = date; to.value = date })
watch([from, to], () => { result.value = null; renewed.value = false; error.value = '' })

async function generate() {
  if (busy.value || !props.online) return
  busy.value = true
  error.value = ''
  renewed.value = false
  result.value = null
  const input = { orgId: props.orgId, projectId: props.projectId, from: from.value, to: to.value }
  try {
    if (periodError.value) throw new Error(periodError.value)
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

// Link vencido abriria o JSON de erro do Storage: pede um novo link para o mesmo período, troca o href e avisa.
// Não navega a aba atual (o usuário perderia a tela do RDO e o código de verificação).
async function download(event: MouseEvent) {
  if (!result.value || Date.now() < result.value.expiresAt) return
  event.preventDefault()
  if (!props.online) {
    result.value = null
    error.value = 'O link de download venceu e o aparelho está sem internet. Conecte-se e gere o PDF de novo.'
    return
  }
  await generate()
  if (!result.value) return
  renewed.value = true
  await nextTick()
  downloadLink.value?.focus()
}
</script>

<template>
  <section class="card">
    <h2>Exportar RDOs em PDF</h2>
    <form @submit.prevent="generate">
      <fieldset :disabled="busy">
        <legend>Período dos Relatórios Diários de Obra (RDOs) fechados</legend>
        <label>Data inicial <input
          v-model="from"
          type="date"
          required
          :aria-invalid="periodError ? 'true' : undefined"
          aria-describedby="rdo-pdf-period-help"
        ></label>
        <label>Data final <input
          v-model="to"
          type="date"
          required
          :aria-invalid="periodError ? 'true' : undefined"
          aria-describedby="rdo-pdf-period-help"
        ></label>
      </fieldset>
      <p
        id="rdo-pdf-period-help"
        aria-live="polite"
        :class="{ error: periodError }"
      >
        {{ periodError || 'O PDF reúne no máximo 31 dias e só inclui RDOs fechados; RDOs ainda abertos não constam.' }}
      </p>
      <button :disabled="busy || !online || !!periodError">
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
          ref="downloadLink"
          :href="result.url"
          target="_blank"
          rel="noopener noreferrer"
          @click="download"
        >Baixar PDF</a>
      </p>
      <p>
        Código de integridade do arquivo PDF (SHA-256). Permite conferir posteriormente se o arquivo PDF não foi alterado após a geração; é diferente do código de integridade de cada RDO impresso no documento.
      </p>
      <p><code style="overflow-wrap: anywhere">{{ result.sha256 }}</code></p>
    </template>
  </section>
</template>
