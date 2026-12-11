<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { myPermissions, type MyPermissions } from '@/features/organizations/api'
import { useSessionStore } from '@/features/auth/session'
import { errorMessage } from '@/shared/lib/errors'
import { formatDateTime } from '@/shared/lib/format'
import PageStamp from '@/shared/ui/PageStamp.vue'
import { exportLinks, listExports, requestExport, type DataExport, type ExportLink } from './api'
import { exportState, formatBytes, stateLabels } from './rules'

const props = defineProps<{ orgId: string }>()
const session = useSessionStore()
const me = ref<MyPermissions | null>(null)
const rows = ref<DataExport[]>([])
const links = ref<Record<string, ExportLink[]>>({})
const loaded = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
let timer: ReturnType<typeof setInterval> | undefined

// Só ajusta a interface: quem decide é o banco (request_data_export e RLS de data_exports).
const isAdmin = computed(() => me.value?.role === 'admin')
const inProgress = computed(() => rows.value.some((row) => ['queued', 'running'].includes(exportState(row))))

async function refresh() {
  const orgId = props.orgId
  const list = await listExports(orgId)
  // Resposta de outra empresa (a tela trocou no meio) é descartada.
  if (orgId !== props.orgId) return
  rows.value = list
  if (inProgress.value && !timer) timer = setInterval(() => refresh().catch(() => undefined), 5000)
  if (!inProgress.value && timer) stopPolling()
}

function stopPolling() {
  clearInterval(timer)
  timer = undefined
}

// Carrega de novo ao trocar de empresa na mesma tela: nada da empresa anterior (linhas, links, consulta) fica.
watch(() => props.orgId, async () => {
  stopPolling()
  rows.value = []
  links.value = {}
  me.value = null
  error.value = ''
  notice.value = ''
  loaded.value = false
  try {
    const uid = session.user?.id
    const orgId = props.orgId
    const permissions = uid ? await myPermissions(orgId, uid) : null
    if (orgId !== props.orgId) return
    me.value = permissions
    if (isAdmin.value) await refresh()
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loaded.value = true
  }
}, { immediate: true })
onBeforeUnmount(stopPolling)

async function start() {
  error.value = ''
  notice.value = ''
  busy.value = true
  try {
    await requestExport(props.orgId)
    notice.value = 'Exportação solicitada. Acompanhe o andamento abaixo; esta página atualiza sozinha.'
    await refresh()
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}

async function showLinks(row: DataExport) {
  error.value = ''
  busy.value = true
  try {
    links.value = { ...links.value, [row.id]: await exportLinks(row.id) }
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="page">
    <PageStamp
      title="Exportar dados da empresa"
      subtitle="Cópia completa para portabilidade, guarda própria ou saída do sistema"
    />
    <p
      v-if="error"
      role="alert"
      class="error"
    >
      {{ error }}
    </p>
    <p
      v-if="notice"
      role="status"
      class="notice"
    >
      {{ notice }}
    </p>
    <p
      v-if="loaded && !isAdmin"
      role="alert"
      class="warning"
    >
      Só o administrador da empresa pode exportar os dados.
    </p>
    <template v-if="isAdmin">
      <section class="panel">
        <p>
          O arquivo traz todas as tabelas da empresa em JSON e CSV (separador ";", datas em UTC), o registro de auditoria
          e os arquivos guardados (PDFs e fotos), com um manifest.json que lista contagens e o SHA-256 de cada arquivo.
          Fotos e documentos vêm em partes de até 40 MB.
        </p>
        <p class="hint">
          O arquivo de exportação fica disponível por 24 horas. Cada link de download vale 10 minutos; se vencer, gere um novo link nesta tela. Não enviamos e-mail: baixe por esta tela. Até 3 exportações a cada 24 horas, uma por vez.
          O arquivo inclui as fotos originais de serviço oculto, que podem conter a localização de onde foram tiradas, e a
          localização registrada das fotos: material de uso interno e de prova, que não deve ser repassado a clientes.
          O arquivo contém dados pessoais de clientes e da equipe e não é criptografado: guarde em local restrito, não
          repasse por e-mail ou aplicativo de mensagem e apague as cópias que não forem mais necessárias. Quem baixa
          responde pela guarda do arquivo.
        </p>
        <button
          type="button"
          :disabled="busy || inProgress"
          @click="start"
        >
          {{ inProgress ? 'Exportação em andamento' : 'Solicitar exportação' }}
        </button>
      </section>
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
          <strong>{{ stateLabels[exportState(row)] }}</strong>
          · solicitada em {{ formatDateTime(row.created_at) }}
          <template v-if="exportState(row) === 'ready'">
            · link válido até {{ formatDateTime(row.expires_at) }}
          </template>
          <p
            v-if="exportState(row) === 'failed' && row.error_message"
            class="hint"
          >
            {{ row.error_message }}
          </p>
          <button
            v-if="exportState(row) === 'ready'"
            type="button"
            :disabled="busy"
            :aria-label="`Gerar links da exportação de ${formatDateTime(row.created_at)}`"
            @click="showLinks(row)"
          >
            {{ links[row.id] ? 'Gerar links de novo' : 'Gerar links' }}
          </button>
          <p
            v-if="links[row.id]"
            class="hint"
          >
            Links válidos por 10 minutos. Se vencerem, gere de novo.
          </p>
          <ol v-if="links[row.id]">
            <li
              v-for="link in links[row.id]"
              :key="link.n"
            >
              <a
                :href="link.url"
                rel="noopener"
              >Baixar parte {{ link.n }} ({{ formatBytes(link.bytes) }})</a>
              <small class="hash">SHA-256 {{ link.sha256 }}</small>
            </li>
          </ol>
        </li>
      </ul>
    </template>
  </main>
</template>

<style scoped>
.exports { list-style: none; padding: 0; display: grid; gap: 0.75rem; }
.hash { display: block; font-family: monospace; overflow-wrap: anywhere; }
</style>
