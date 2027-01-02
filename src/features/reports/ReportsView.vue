<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useSessionStore } from '@/features/auth/session'
import { supabase } from '@/services/supabase'
import { NEW_LINK_HINT, trackOpenLink } from '@/shared/lib/unsavedEdits'
import {
  createReportLink, formatReportDay, formatReportTime, listReportLinks, listReports, reportError, reportStorage,
  reportTitle, reportTitles, revokeReportLink, withdrawReport, type InternalReport, type ReportKind, type ReportLink,
} from './api'

const props = defineProps<{ orgId: string; projectId: string }>()
const session = useSessionStore()
const reports = ref<InternalReport[]>([])
const links = ref<ReportLink[]>([])
const canManage = ref(false)
// Obra arquivada: o banco recusa gerar relatório e criar link (42501); ver, revogar e retirar continuam.
const archived = ref(false)
const kind = ref<ReportKind>('progress_weekly')
const from = ref('')
const to = ref('')
const publish = ref(false)
const days = ref(7)
const busy = ref(false)
const generating = ref(false)
const loading = ref(true)
const error = ref('')
const loadFailed = ref(false)
const notice = ref('')
const listHeading = ref<HTMLElement>()
const opened = ref<{ id: string; url: string } | null>(null)
// O link do PDF vale 60 s (report-pdf): perto de vencer, "Abrir PDF" some e a pessoa carrega de novo.
const OPEN_LINK_MS = 50_000
watch(opened, (value, _old, onCleanup) => {
  if (!value) return
  const timer = setTimeout(() => { if (opened.value === value) opened.value = null }, OPEN_LINK_MS)
  onCleanup(() => clearTimeout(timer))
})
const shared = ref<{ id: string; url: string } | null>(null)
trackOpenLink(() => !!shared.value && NEW_LINK_HINT)
const whatsapp = computed(() => shared.value ? `https://wa.me/?text=${encodeURIComponent(shared.value.url)}` : '')
// Nome para leitor de tela: a lista repete os botões, e a correção de um relatório tem o mesmo tipo e período.
const describe = (report: InternalReport) => `${reportTitle(report.kind)}, ${formatReportDay(report.period_start)} a `
  + formatReportDay(report.period_end) + (report.generated_at ? `, gerado em ${formatReportTime(report.generated_at)}` : '')
let request: { id: string; fingerprint: string } | undefined
let scope = 0
// Rede que cai sem o aparelho perceber: o pedido não falha nem responde. Passa dos 14 s que o cliente do Supabase pode
// levar repetindo as duas etapas da leitura (7 s cada).
const LOAD_TIMEOUT_MS = 15_000

async function fetchList() {
  const { orgId, projectId } = props
  const member = session.user ? await supabase.from('organization_members').select('role,status')
    .eq('organization_id', orgId).eq('profile_id', session.user.id).maybeSingle() : null
  // Sem o papel, a lista abriria sem as ações do engenheiro, como se ele não tivesse permissão.
  if (member?.error) throw member.error
  const role = member?.data?.role
  const manager = member?.data?.status === 'active' && (role === 'admin' || role === 'engineer')
  const [rows, shares, project] = await Promise.all([listReports(orgId, projectId), manager ? listReportLinks(orgId, projectId) : [],
    supabase.from('projects').select('archived_at,status').eq('organization_id', orgId).eq('id', projectId).maybeSingle()])
  // Esta leitura só serve para esconder dois botões: se falhar, a obra vale como não arquivada (o banco recusa do mesmo jeito).
  const archived = !project.error && (!!project.data?.archived_at || project.data?.status === 'archived')
  return { manager, rows, shares, archived }
}

async function load(current: number) {
  // A resposta que chega depois do limite é descartada: só o resultado da corrida vai para a tela.
  const list = await Promise.race([fetchList(), new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('O servidor não respondeu. Confira a internet e tente novamente.')), LOAD_TIMEOUT_MS)
  })])
  if (current !== scope) return
  canManage.value = list.manager
  archived.value = list.archived
  reports.value = list.rows
  links.value = list.shares
}

async function start() {
  const current = ++scope
  request = undefined
  reports.value = []
  links.value = []
  canManage.value = false
  archived.value = false
  opened.value = null
  shared.value = null
  error.value = ''
  loadFailed.value = false
  notice.value = ''
  busy.value = false
  loading.value = true
  try {
    await load(current)
  } catch (failure) {
    if (current === scope) {
      error.value = reportError(failure, 'Não foi possível listar os relatórios.')
      loadFailed.value = true
    }
  } finally {
    if (current === scope) loading.value = false
  }
}

watch([() => props.orgId, () => props.projectId, () => session.user?.id], start, { immediate: true })

function retry() {
  // O botão some ao tocar: o foco vai para o título da lista, e não para o início da página.
  listHeading.value?.focus()
  return start()
}

// A operação já valeu: falha ao reler a lista não pode parecer falha dela (e convidar a repetir).
async function reread(current: number, done: string) {
  try {
    await load(current)
    if (current === scope) notice.value = done
  } catch {
    if (current === scope) notice.value = `${done} A lista não foi atualizada; recarregue a página antes de repetir.`
  }
}

async function perform(action: (current: number) => Promise<void>) {
  if (busy.value) return
  const current = scope
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await action(current)
  } catch (failure) {
    if (current === scope) error.value = reportError(failure, 'Não foi possível concluir a operação.')
  } finally {
    if (current === scope) busy.value = false
  }
}

// Limites do banco (prepare_report_pdf): semanal até 7 dias; mensal e fotográfico até 31; o fim não pode ser depois de hoje
// (dia de São Paulo). Sem a checagem, a pessoa só descobriria na resposta do servidor.
const MAX_DAYS: Record<ReportKind, number> = { progress_weekly: 7, progress_monthly: 31, photo: 31 }
const todayInSaoPaulo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
function periodProblem(reportKind: ReportKind, start: string, end: string, today = todayInSaoPaulo()) {
  if (end < start) return 'A data final não pode ser antes da inicial.'
  if (end > today) return 'A data final não pode ser depois de hoje.'
  const length = (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1
  if (length > MAX_DAYS[reportKind]) {
    return `Este tipo de relatório cobre no máximo ${MAX_DAYS[reportKind]} dias. Escolha um período menor.`
  }
  return ''
}

function generate() {
  const problem = periodProblem(kind.value, from.value, to.value)
  if (problem) { notice.value = ''; error.value = problem; return }
  generating.value = true
  return perform(async (current) => {
    const fields = { orgId: props.orgId, projectId: props.projectId, kind: kind.value, from: from.value, to: to.value, publish: publish.value }
    const fingerprint = JSON.stringify(fields)
    if (request?.fingerprint !== fingerprint) request = { id: crypto.randomUUID(), fingerprint }
    const sent = request
    const result = await reportStorage.generate({ ...fields, reportId: sent.id }).catch((failure: unknown) => {
      // Foto ocultada durante a geração: o retrato congelado neste id não fecha mais; a próxima tentativa usa outro id.
      // Só se ainda for este pedido: a recusa atrasada de outra obra não apaga o id de uma geração mais nova.
      if (failure instanceof Error && /Gere o relatório de novo/.test(failure.message) && request === sent) request = undefined
      throw failure
    })
    if (current !== scope) return
    // O PDF já existe: falha ao reler a lista ou o link não pode parecer falha da geração. O id fica, e gerar de novo
    // com os mesmos dados reabre este relatório em vez de criar outro.
    try {
      await load(current)
      const url = await reportStorage.signedUrl(result.id)
      if (current === scope) {
        opened.value = { id: result.id, url }
        request = undefined
      }
    } catch {
      if (current === scope) notice.value = 'Relatório gerado. A lista ou o link do PDF não carregaram; recarregue a página para abri-lo.'
    }
  }).finally(() => { generating.value = false })
}

function open(id: string) {
  return perform(async (current) => {
    const url = await reportStorage.signedUrl(id)
    if (current === scope) opened.value = { id, url }
  })
}

function share(id: string) {
  return perform(async (current) => {
    const url = await createReportLink(id, days.value)
    if (current !== scope) return
    shared.value = { id, url }
    await reread(current, 'Link criado.')
  })
}

function withdraw(id: string) {
  if (!window.confirm('Retirar este relatório do portal? O cliente e quem tiver links compartilhados deixarão de acessar o PDF. O registro e as ciências já registradas continuam guardados. Não é possível desfazer.')) return
  return perform(async (current) => {
    await withdrawReport(id)
    if (current !== scope) return
    shared.value = null
    await reread(current, 'Relatório retirado do portal.')
  })
}

function revoke(id: string) {
  return perform(async (current) => {
    await revokeReportLink(id)
    if (current !== scope) return
    shared.value = null
    await reread(current, 'Link revogado.')
  })
}
</script>

<template>
  <main class="container">
    <RouterLink :to="`/org/${orgId}/obras/${projectId}`">
      Voltar à obra
    </RouterLink>
    <h1>Relatórios da obra</h1>
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="notice"
      role="status"
    >
      {{ notice }}
    </p>
    <button
      v-if="loadFailed"
      class="button"
      type="button"
      @click="retry"
    >
      Tentar de novo
    </button>
    <p
      v-if="loading"
      role="status"
    >
      Carregando relatórios…
    </p>
    <p
      v-if="canManage && archived"
      class="hint"
    >
      Obra arquivada: não dá para gerar relatórios nem criar links. Você ainda pode abrir os relatórios, revogar links e retirar do portal.
    </p>
    <form
      v-if="canManage && !archived"
      class="card"
      @submit.prevent="generate"
    >
      <h2>Gerar relatório PDF</h2>
      <fieldset :disabled="busy">
        <label>
          Tipo
          <select v-model="kind">
            <option
              v-for="(label, key) in reportTitles"
              :key="key"
              :value="key"
            >
              {{ label }}
            </option>
          </select>
        </label>
        <label>Início <input
          v-model="from"
          type="date"
          required
        ></label>
        <label>Fim <input
          v-model="to"
          type="date"
          :min="from"
          :max="todayInSaoPaulo()"
          required
        ></label>
        <label><input
          v-model="publish"
          type="checkbox"
        > Publicar no portal e permitir compartilhamento</label>
        <p class="hint">
          O relatório publicado fica imutável e visível ao cliente; para corrigir, gere um novo. Quem tiver o link poderá
          abrir o PDF até a validade ou até você revogar. Confira o conteúdo antes de publicar.
        </p>
        <button
          class="button"
          type="submit"
        >
          {{ generating ? 'Gerando o PDF… pode levar até 1 minuto' : 'Gerar PDF' }}
        </button>
      </fieldset>
    </form>
    <h2
      ref="listHeading"
      tabindex="-1"
    >
      Relatórios gerados
    </h2>
    <p v-if="!loading && !loadFailed && reports.length === 0">
      Nenhum relatório gerado.
    </p>
    <article
      v-for="report in reports"
      :key="report.id"
      class="card"
    >
      <h3>{{ reportTitle(report.kind) }}</h3>
      <p>{{ formatReportDay(report.period_start) }} a {{ formatReportDay(report.period_end) }}</p>
      <p
        v-if="report.withdrawn_at"
        class="muted"
      >
        Retirado do portal em {{ formatReportTime(report.withdrawn_at) }}
      </p>
      <button
        class="button"
        type="button"
        :disabled="busy"
        :aria-label="`Carregar PDF: ${describe(report)}`"
        @click="open(report.id)"
      >
        Carregar PDF
      </button>
      <a
        v-if="opened?.id === report.id"
        :href="opened.url"
        target="_blank"
        rel="noopener noreferrer"
        :aria-label="`Abrir PDF: ${describe(report)}`"
      >
        Abrir PDF
      </a>
      <template v-if="canManage && report.publish_to_client && !report.withdrawn_at">
        <form
          v-if="!archived"
          @submit.prevent="share(report.id)"
        >
          <label>Validade em dias <input
            v-model.number="days"
            type="number"
            min="1"
            max="30"
            required
            :aria-label="`Validade em dias do link: ${describe(report)}`"
          ></label>
          <button
            class="button"
            type="submit"
            :disabled="busy"
            :aria-label="`Criar link: ${describe(report)}`"
          >
            Criar link
          </button>
        </form>
        <div v-if="shared?.id === report.id">
          <label>Link do relatório <input
            :value="shared.url"
            readonly
            @focus="($event.target as HTMLInputElement).select()"
          ></label>
          <a
            :href="whatsapp"
            target="_blank"
            rel="noopener noreferrer"
          >Enviar por WhatsApp</a>
        </div>
        <ul v-if="links.some(link => link.report_snapshot_id === report.id)">
          <li
            v-for="link in links.filter(item => item.report_snapshot_id === report.id)"
            :key="link.id"
          >
            {{ link.revoked_at ? 'Revogado' : `Válido até ${formatReportTime(link.expires_at)}` }} · {{ link.access_count === 1 ? '1 acesso' : `${link.access_count} acessos` }}
            <button
              v-if="!link.revoked_at"
              type="button"
              :disabled="busy"
              :aria-label="`Revogar link válido até ${formatReportTime(link.expires_at)}: ${describe(report)}`"
              @click="revoke(link.id)"
            >
              Revogar
            </button>
          </li>
        </ul>
        <button
          type="button"
          :disabled="busy"
          :aria-label="`Retirar do portal: ${describe(report)}`"
          @click="withdraw(report.id)"
        >
          Retirar do portal
        </button>
      </template>
    </article>
  </main>
</template>
