<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useSessionStore } from '@/features/auth/session'
import { supabase } from '@/services/supabase'
import { formatReportDay, formatReportTime, reportStorage, reportTitle } from '@/features/reports/api'
import type { PortalUpdateItem } from '../api'

const props = defineProps<{ projectId: string; update?: PortalUpdateItem }>()

// Natureza e limite da ciência (AGENTS §4): registro eletrônico simples, não aprovação técnica nem aceite.
// [RECOMENDAÇÃO] validar a redação com o advogado (LGPD e Lei 14.063/2020).
const ACK_NOTICE = 'Ciência indica que você viu este conteúdo. Não é aprovação técnica nem aceite da obra. '
  + 'O sistema registra, em assinatura eletrônica simples (Lei 14.063/2020), quem tomou ciência, quando, o IP e o '
  + 'navegador usados e qual versão do conteúdo foi vista. A ciência não é laudo, não é assinatura qualificada e não '
  + 'substitui ART, RRT ou TRT. A avaliação técnica e o aceite da obra continuam com o responsável técnico e com o '
  + 'contrato entre as partes.'
const session = useSessionStore()
type Acknowledgment = { content_hash: string; content_version: string; can_acknowledge: boolean; acknowledged_at: string | null }
type Report = Acknowledgment & { id: string; kind: string; period_start: string; period_end: string }
const reports = ref<Report[]>([])
const updateState = ref<Acknowledgment>()
const opened = ref<{ id: string; url: string; viewed: boolean }>()
// Nos botões vira aria-disabled, e não disabled: o foco do teclado continua neles durante a espera.
const busy = ref(false)
const loadingId = ref('')
const pdfStatus = ref('')
const error = ref('')
let scope = 0

function clearOpened() {
  if (opened.value) URL.revokeObjectURL(opened.value.url)
  opened.value = undefined
}

onBeforeUnmount(() => {
  scope++
  clearOpened()
})

async function load() {
  const current = ++scope
  const { projectId, update } = props
  reports.value = []
  updateState.value = undefined
  clearOpened()
  error.value = ''
  pdfStatus.value = ''
  loadingId.value = ''
  busy.value = false
  if (!session.user) return
  if (update) {
    const result = await supabase.rpc('portal_update_ack_state', {
      p_project: projectId, p_update: update.id, p_title: update.title, p_body: update.body,
      p_type: update.type, p_published_at: update.published_at,
    }).maybeSingle()
    if (current !== scope) return
    if (result.error) error.value = 'Não foi possível consultar a ciência desta atualização.'
    else updateState.value = result.data ?? undefined
    return
  }
  const { data, error: failure } = await supabase.rpc('portal_list_reports', { p_project: projectId })
  if (current !== scope) return
  if (failure) error.value = 'Não foi possível consultar os relatórios da obra.'
  else reports.value = data ?? []
}

// Uma fonte por valor: uma função que devolve lista dispara a cada releitura da sessão e fecharia o PDF aberto.
watch([() => session.user?.id, () => props.projectId, () => props.update?.id, () => props.update?.title,
  () => props.update?.body, () => props.update?.type, () => props.update?.published_at], load, { immediate: true })

async function open(report: Report) {
  if (busy.value) return
  const current = scope
  busy.value = true
  loadingId.value = report.id
  error.value = ''
  pdfStatus.value = 'Carregando PDF…'
  clearOpened()
  try {
    const url = await reportStorage.signedUrl(report.id)
    const file = await reportStorage.download(url, report.content_hash)
    if (current === scope) {
      opened.value = { id: report.id, url: URL.createObjectURL(file), viewed: false }
      pdfStatus.value = 'PDF pronto. Use o link "Abrir PDF" para ver o relatório.'
    }
  } catch {
    if (current === scope) {
      error.value = 'Não foi possível abrir o relatório.'
      pdfStatus.value = ''
    }
  } finally {
    if (current === scope) {
      busy.value = false
      loadingId.value = ''
    }
  }
}

async function acknowledge(target: string, state: Acknowledgment, type: 'project_update' | 'report_snapshot') {
  if (busy.value) return
  const current = scope
  busy.value = true
  error.value = ''
  try {
    const { data, error: failure } = await supabase.rpc('portal_acknowledge', {
      p_project: props.projectId, p_target_type: type, p_target: target,
      p_content_hash: state.content_hash, p_content_version: state.content_version,
    })
    if (current !== scope) return
    if (failure?.code === '40001') {
      error.value = type === 'report_snapshot'
        ? 'O relatório mudou. Reabra o PDF antes de registrar ciência.'
        : 'Esta atualização mudou. Recarregue a página para ver o novo conteúdo antes de registrar ciência.'
    }
    // PDF não aberto por esta pessoa (ou aberto antes de o servidor registrar aberturas): abrir de novo resolve.
    else if (failure?.code === '55000') {
      error.value = 'Abra o PDF do relatório antes de registrar ciência. Se você já o abriu antes da última atualização do'
        + ' sistema, toque de novo em "Carregar PDF" e abra o relatório: isso basta.'
    }
    else if (failure || !data) error.value = 'Não foi possível registrar ciência.'
    else {
      state.acknowledged_at = data
      // O botão sai da tela: leva o foco para a confirmação, que fica sempre montada.
      await nextTick()
      document.getElementById(`ack-done-${target}`)?.focus()
    }
  } catch {
    if (current === scope) error.value = 'Não foi possível registrar ciência.'
  } finally {
    if (current === scope) busy.value = false
  }
}
</script>

<template>
  <div v-if="update">
    <template v-if="updateState && (updateState.can_acknowledge || updateState.acknowledged_at)">
      <p :id="`ack-notice-${update.id}`">
        {{ ACK_NOTICE }}
      </p>
      <p
        :id="`ack-done-${update.id}`"
        role="status"
        tabindex="-1"
      >
        <template v-if="updateState.acknowledged_at">
          Ciência registrada em {{ formatReportTime(updateState.acknowledged_at) }}.
        </template>
      </p>
      <button
        v-if="!updateState.acknowledged_at"
        type="button"
        class="portal-btn-secondary"
        :aria-label="`Registrar ciência de ${update.title}`"
        :aria-describedby="`ack-notice-${update.id}`"
        :aria-disabled="busy"
        @click="acknowledge(update.id, updateState, 'project_update')"
      >
        Registrar ciência
      </button>
    </template>
    <p role="alert">
      {{ error }}
    </p>
    <button
      v-if="error && !updateState"
      type="button"
      class="portal-btn-secondary"
      @click="load"
    >
      Tentar de novo
    </button>
  </div>
  <section
    v-else-if="reports.length || error"
    aria-label="Relatórios publicados"
  >
    <h2>Relatórios publicados</h2>
    <p class="muted">
      Para registrar a ciência de um relatório: toque em "Carregar PDF", depois em "Abrir PDF (nova aba)" ou "Baixar PDF" e leia o
      relatório. Só então aparece o botão "Registrar ciência". Se o PDF não abrir no app instalado, tente no navegador do celular.
    </p>
    <p role="status">
      {{ pdfStatus }}
    </p>
    <p role="alert">
      {{ error }}
    </p>
    <article
      v-for="report in reports"
      :key="report.id"
      class="portal-card"
    >
      <h3>{{ reportTitle(report.kind) }}</h3>
      <p>{{ formatReportDay(report.period_start) }} a {{ formatReportDay(report.period_end) }}</p>
      <button
        type="button"
        class="portal-btn-secondary"
        :aria-label="`Carregar PDF: ${reportTitle(report.kind)} (${formatReportDay(report.period_start)} a ${formatReportDay(report.period_end)})`"
        :aria-disabled="busy"
        @click="open(report)"
      >
        {{ loadingId === report.id ? 'Carregando PDF…' : 'Carregar PDF' }}
      </button>
      <a
        v-if="opened?.id === report.id"
        :href="opened.url"
        target="_blank"
        rel="noopener noreferrer"
        :aria-label="`Abrir PDF: ${reportTitle(report.kind)} (abre em nova aba)`"
        @click="opened.viewed = true"
      >
        Abrir PDF (nova aba)
      </a>
      <a
        v-if="opened?.id === report.id"
        :href="opened.url"
        :download="`relatorio-${report.period_start}.pdf`"
        :aria-label="`Baixar PDF: ${reportTitle(report.kind)} (${formatReportDay(report.period_start)} a ${formatReportDay(report.period_end)})`"
        @click="opened.viewed = true"
      >
        Baixar PDF
      </a>
      <template v-if="report.can_acknowledge || report.acknowledged_at">
        <p :id="`ack-notice-${report.id}`">
          {{ ACK_NOTICE }}
        </p>
        <p
          :id="`ack-done-${report.id}`"
          role="status"
          tabindex="-1"
        >
          <template v-if="report.acknowledged_at">
            Ciência registrada em {{ formatReportTime(report.acknowledged_at) }}.
          </template>
        </p>
        <p
          v-if="!report.acknowledged_at && !(opened?.id === report.id && opened.viewed)"
          class="muted"
        >
          Carregue e abra o PDF antes de registrar a ciência.
        </p>
        <button
          v-else-if="!report.acknowledged_at"
          type="button"
          class="portal-btn-secondary"
          :aria-label="`Registrar ciência de ${reportTitle(report.kind)}`"
          :aria-describedby="`ack-notice-${report.id}`"
          :aria-disabled="busy"
          @click="acknowledge(report.id, report, 'report_snapshot')"
        >
          Registrar ciência
        </button>
      </template>
    </article>
  </section>
</template>
