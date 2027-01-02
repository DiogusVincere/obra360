<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { myPermissions, type MyPermissions } from '@/features/organizations/api'
import { useSessionStore } from '@/features/auth/session'
import { errorMessage } from '@/shared/lib/errors'
import { formatDateTime } from '@/shared/lib/format'
import PageStamp from '@/shared/ui/PageStamp.vue'
import { exportLinks, listExports, requestExport, type DataExport, type ExportLink } from './api'
import { exportState, failureText, formatBytes, formatClock, LINK_TTL_MS, missingFilesText, stateLabels } from './rules'

const props = defineProps<{ orgId: string }>()
const session = useSessionStore()
const root = ref<HTMLElement | null>(null)
const me = ref<MyPermissions | null>(null)
const rows = ref<DataExport[]>([])
const links = ref<Record<string, { items: ExportLink[]; until: number }>>({})
const loaded = ref(false)
const loadFailed = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const live = ref('')
const refreshFailed = ref(false)
// Relógio reativo: estados e links vencem na tela mesmo depois de o polling parar.
const now = ref(Date.now())
const clock = setInterval(() => { now.value = Date.now() }, 1000)
let timer: ReturnType<typeof setInterval> | undefined
// Fora da tela, uma resposta que chega depois não pode criar acompanhamento: ninguém mais o pararia.
let unmounted = false

// Só ajusta a interface: quem decide é o banco (request_data_export e RLS de data_exports).
const isAdmin = computed(() => me.value?.role === 'admin')
const stateOf = (row: DataExport) => exportState(row, now.value)
const inProgress = computed(() => rows.value.some((row) => ['queued', 'running'].includes(stateOf(row))))
const linksValid = (id: string) => (links.value[id]?.until ?? 0) > now.value

function focusLater(selector: string) {
  void nextTick(() => root.value?.querySelector<HTMLElement>(selector)?.focus())
}

async function refresh() {
  const orgId = props.orgId
  const before = new Map(rows.value.map((row) => [row.id, stateOf(row)]))
  const list = await listExports(orgId)
  // Resposta de outra empresa (a tela trocou no meio) é descartada.
  if (orgId !== props.orgId) return
  rows.value = list
  refreshFailed.value = false
  for (const row of list) {
    const old = before.get(row.id)
    if (old && old !== stateOf(row)) {
      live.value = `Exportação de ${formatDateTime(row.created_at)}: ${stateLabels[stateOf(row)]}.`
    }
  }
  if (inProgress.value && !timer && !unmounted) timer = setInterval(() => void refreshQuietly(), 5000)
  if (!inProgress.value && timer) stopPolling()
}

// Falha de atualização não derruba a tela: avisa de forma discreta e tenta de novo no próximo ciclo.
async function refreshQuietly() {
  try {
    await refresh()
  } catch {
    refreshFailed.value = true
  }
}

function stopPolling() {
  clearInterval(timer)
  timer = undefined
}

async function load() {
  stopPolling()
  rows.value = []
  links.value = {}
  me.value = null
  error.value = ''
  notice.value = ''
  live.value = ''
  refreshFailed.value = false
  loadFailed.value = false
  loaded.value = false
  try {
    const uid = session.user?.id
    const orgId = props.orgId
    const permissions = uid ? await myPermissions(orgId, uid) : null
    if (orgId !== props.orgId) return
    me.value = permissions
    if (isAdmin.value) await refresh()
  } catch (e) {
    loadFailed.value = true
    error.value = `Não foi possível carregar a página. Verifique a conexão e tente de novo. (${errorMessage(e)})`
  } finally {
    loaded.value = true
  }
}

// Carrega de novo ao trocar de empresa na mesma tela: nada da empresa anterior (linhas, links, consulta) fica.
watch(() => props.orgId, load, { immediate: true })
onBeforeUnmount(() => {
  unmounted = true
  stopPolling()
  clearInterval(clock)
})

async function start() {
  error.value = ''
  notice.value = ''
  busy.value = true
  try {
    await requestExport(props.orgId)
    notice.value = 'Exportação solicitada. Acompanhe o andamento abaixo; esta página atualiza sozinha.'
    focusLater('#export-notice')
    // O pedido já foi aceito: o acompanhamento começa mesmo se a primeira leitura falhar (o aviso discreto mostra a falha).
    if (unmounted) return
    if (!timer) timer = setInterval(() => void refreshQuietly(), 5000)
    await refreshQuietly()
  } catch (e) {
    error.value = errorMessage(e)
    focusLater('#export-error')
  } finally {
    busy.value = false
  }
}

async function showLinks(row: DataExport) {
  error.value = ''
  busy.value = true
  try {
    const items = await exportLinks(row.id)
    // Como o servidor: o link nunca vale além do fim da exportação.
    const until = Math.min(Date.now() + LINK_TTL_MS, Date.parse(row.expires_at ?? '') || Infinity)
    links.value = { ...links.value, [row.id]: { items, until } }
    live.value = `Links gerados. Valem até ${formatClock(until)}.`
    focusLater(`#links-${row.id}`)
  } catch (e) {
    error.value = errorMessage(e)
    focusLater('#export-error')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main
    ref="root"
    class="page"
  >
    <PageStamp
      title="Exportar dados da empresa"
      subtitle="Baixe uma cópia completa dos dados e arquivos da empresa para guardar ou levar para outro sistema."
    />
    <div
      id="export-error"
      tabindex="-1"
      role="alert"
    >
      <p
        v-if="error"
        class="error"
      >
        {{ error }}
      </p>
      <button
        v-if="loadFailed"
        type="button"
        class="touch"
        @click="load"
      >
        Tentar de novo
      </button>
    </div>
    <div
      id="export-notice"
      tabindex="-1"
      role="status"
      aria-live="polite"
    >
      <p
        v-if="notice"
        class="notice"
      >
        {{ notice }}
      </p>
    </div>
    <div
      role="status"
      aria-live="polite"
      class="sr-live"
    >
      {{ live }}
    </div>
    <div role="alert">
      <p
        v-if="loaded && !loadFailed && !isAdmin"
        class="warning"
      >
        Só o administrador da empresa pode exportar os dados.
      </p>
    </div>
    <template v-if="isAdmin">
      <section
        class="panel"
        aria-labelledby="export-request"
      >
        <h2 id="export-request">
          Solicitar exportação
        </h2>
        <p>
          Você recebe um ou mais arquivos ZIP (pastas compactadas que abrem no computador e no celular) com os dados da
          empresa, o registro de alterações e os arquivos guardados, como fotos, documentos e os PDFs já emitidos de
          RDO e de relatórios. Empresa com muitos dados recebe várias partes: baixe todas para ter a cópia completa.
        </p>
        <p class="warning">
          <strong>Atenção:</strong> O arquivo contém dados pessoais de clientes e equipe. Guarde em local seguro e não compartilhe.
        </p>
        <p class="hint">
          O arquivo fica disponível por 24 horas. Cada link de download vale só 2 minutos; se vencer, gere novos links
          nesta tela (até 10 vezes por hora para cada exportação). Não enviamos e-mail: baixe por esta tela. Você pode
          pedir até 3 exportações a cada 24 horas, uma por vez. Quando a nova fica pronta, ela substitui a anterior.
        </p>
        <p class="hint">
          O arquivo inclui as fotos originais de serviço oculto, que podem mostrar onde foram tiradas: é material de uso
          interno e de prova, que não deve ser repassado a clientes. O arquivo não é protegido por senha: apague as
          cópias que não forem mais necessárias. Quem baixa responde pela guarda do arquivo.
        </p>
        <details>
          <summary>Detalhes técnicos</summary>
          <p class="hint">
            Os dados vêm em JSON e CSV (separador ";", datas em UTC). O arquivo manifest.json, na última parte
            de dados, lista as partes, as contagens, os arquivos que faltaram e o código SHA-256 de cada arquivo de
            dados, usado para conferir se o download chegou inteiro. As fotos e os documentos têm a lista na própria parte.
          </p>
        </details>
        <button
          type="button"
          class="touch"
          :disabled="busy || inProgress"
          @click="start"
        >
          {{ inProgress ? 'Exportação em andamento' : 'Solicitar exportação' }}
        </button>
      </section>
      <section aria-labelledby="export-history">
        <h2 id="export-history">
          Histórico de exportações
        </h2>
        <p class="hint">
          Mostramos as 10 últimas exportações.
          <button
            type="button"
            class="touch"
            @click="refreshQuietly"
          >
            Atualizar agora
          </button>
        </p>
        <div role="status">
          <p
            v-if="refreshFailed"
            class="hint"
          >
            Não foi possível atualizar; tentando de novo.
          </p>
        </div>
        <p v-if="loaded && !rows.length">
          Nenhuma exportação solicitada ainda.
        </p>
        <ul
          v-else
          class="exports"
        >
          <li
            v-for="row in rows"
            :key="row.id"
          >
            <strong>{{ stateLabels[stateOf(row)] }}</strong>
            <span aria-hidden="true"> · </span>solicitada em {{ formatDateTime(row.created_at) }}
            <template v-if="stateOf(row) === 'ready'">
              <span aria-hidden="true"> · </span>arquivo disponível até {{ formatDateTime(row.expires_at) }}
            </template>
            <p
              v-if="stateOf(row) === 'ready' && row.missing_files > 0"
              class="warning"
            >
              <strong>Atenção:</strong> {{ missingFilesText(row.missing_files) }}
            </p>
            <p
              v-if="stateOf(row) === 'failed'"
              class="hint"
            >
              {{ failureText(row.status === 'failed' ? row.error_message : 'interrompido') }}
            </p>
            <button
              v-if="stateOf(row) === 'ready'"
              type="button"
              class="touch"
              :disabled="busy"
              :aria-label="`${links[row.id] && !linksValid(row.id) ? 'Gerar novos links' : links[row.id] ? 'Gerar links de novo' : 'Gerar links'} da exportação de ${formatDateTime(row.created_at)}`"
              @click="showLinks(row)"
            >
              {{ links[row.id] ? (linksValid(row.id) ? 'Gerar links de novo' : 'Gerar novos links') : 'Gerar links' }}
            </button>
            <template v-if="links[row.id]">
              <div
                :id="`links-${row.id}`"
                tabindex="-1"
              >
                <p
                  v-if="linksValid(row.id)"
                  class="hint"
                >
                  Links válidos por 2 minutos. Válido até {{ formatClock(links[row.id]!.until) }}.
                </p>
                <p
                  v-else
                  class="hint"
                >
                  Os links venceram. Use "Gerar novos links".
                </p>
                <p class="warning">
                  <strong>Atenção:</strong> O arquivo contém dados pessoais de clientes e equipe. Guarde em local seguro e não compartilhe.
                </p>
              </div>
              <ol>
                <li
                  v-for="link in links[row.id]!.items"
                  :key="link.n"
                >
                  <a
                    v-if="linksValid(row.id)"
                    class="download"
                    :href="link.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    :aria-label="`Baixar parte ${link.n} de ${links[row.id]!.items.length} (ZIP, ${formatBytes(link.bytes)}), exportação de ${formatDateTime(row.created_at)}`"
                  >Baixar parte {{ link.n }} de {{ links[row.id]!.items.length }} (ZIP, {{ formatBytes(link.bytes) }})</a>
                  <span
                    v-else
                    class="hint"
                  >Parte {{ link.n }} de {{ links[row.id]!.items.length }}: link vencido</span>
                </li>
              </ol>
              <details>
                <!-- Um por exportação: o leitor de tela distingue pela data, o texto visível não muda. -->
                <summary>Detalhes técnicos<span class="sr-only"> da exportação de {{ formatDateTime(row.created_at) }}</span></summary>
                <small
                  v-for="link in links[row.id]!.items"
                  :key="link.n"
                  class="hash"
                >Parte {{ link.n }} SHA-256 {{ link.sha256 }}</small>
              </details>
            </template>
          </li>
        </ul>
      </section>
    </template>
  </main>
</template>

<style scoped>
.exports { list-style: none; padding: 0; display: grid; gap: 0.75rem; }
.hash { display: block; font-family: monospace; overflow-wrap: anywhere; }
.touch { min-height: 44px; }
.download { display: inline-flex; align-items: center; min-height: 44px; }
.sr-live { min-height: 0; }
summary { display: flex; align-items: center; min-height: 44px; cursor: pointer; }
#export-error:focus, #export-notice:focus { outline: 2px solid currentColor; }
</style>
