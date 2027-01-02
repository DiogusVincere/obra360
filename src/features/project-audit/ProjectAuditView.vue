<script setup lang="ts">
import { nextTick, ref, shallowRef, watch } from 'vue'
import { supabase } from '@/services/supabase'
import { workspaceAccess } from '@/features/projects/access'
import PageStamp from '@/shared/ui/PageStamp.vue'
import {
  actionLabel,
  actorDisplay,
  eventEntityLabel,
  formatAuditDateTime,
  loadMoreAnnouncement,
  resolveAction,
  summarizeChange,
  type AuditActionKind,
  type AuditEventRow,
} from './rules'

const props = defineProps<{ orgId: string; projectId: string }>()

const PAGE_SIZE = 50
// Rede que cai sem o aparelho perceber: o pedido não falha nem responde, e "Carregando" ficaria para sempre (como em Relatórios).
const LOAD_TIMEOUT_MS = 15_000

const projectName = ref('')
// shallowRef: o tipo Json recursivo estoura o UnwrapRef do Vue; a lista é trocada inteira, nunca mutada.
const events = shallowRef<AuditEventRow[]>([])
const hasMore = ref(false)
const allowed = ref(false)
const loading = ref(false)
const loadingMore = ref(false)
const listEl = ref<HTMLOListElement | null>(null)
const error = ref('')
const loadMoreError = ref('')
const announcement = ref('')

let loadRequest = 0

function actionTagClass(kind: AuditActionKind): string {
  if (kind === 'insert') return 'tag-ok'
  if (kind === 'archive' || kind === 'delete') return 'tag-alerta'
  return ''
}

function friendlyError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code
  if (code === '42501') return 'Você não tem permissão para consultar o histórico interno desta obra.'
  return 'Não foi possível carregar o histórico. Tente de novo.'
}

async function fetchPage(before?: { at: string; id: number }): Promise<{ items: AuditEventRow[]; more: boolean }> {
  const { data, error: rpcError } = await supabase.rpc('list_project_audit', {
    p_org: props.orgId,
    p_project: props.projectId,
    p_before: before?.at,
    p_before_id: before?.id,
    p_limit: PAGE_SIZE + 1,
  })
  if (rpcError) throw rpcError
  const rows: AuditEventRow[] = data ?? []
  return {
    items: rows.slice(0, PAGE_SIZE),
    more: rows.length > PAGE_SIZE,
  }
}

async function loadInitial() {
  const request = ++loadRequest
  projectName.value = ''
  events.value = []
  hasMore.value = false
  allowed.value = false
  error.value = ''
  loadMoreError.value = ''
  announcement.value = ''
  loading.value = true
  loadingMore.value = false
  const timer = setTimeout(() => {
    if (request !== loadRequest) return
    loadRequest++ // a resposta atrasada é descartada
    error.value = 'O servidor não respondeu. Confira a internet e tente de novo.'
    loading.value = false
  }, LOAD_TIMEOUT_MS)
  try {
    const access = await workspaceAccess(props.orgId)
    if (request !== loadRequest) return
    if (!access.edit) {
      error.value = 'Você não tem permissão para consultar o histórico interno desta obra.'
      return
    }
    allowed.value = true
    const [projectResult, page] = await Promise.all([
      supabase.from('projects').select('name')
        .eq('organization_id', props.orgId)
        .eq('id', props.projectId)
        .maybeSingle(),
      fetchPage(),
    ])
    if (request !== loadRequest) return
    if (projectResult.error) throw projectResult.error
    projectName.value = projectResult.data?.name ?? ''
    events.value = page.items
    hasMore.value = page.more
  } catch (err) {
    if (request === loadRequest) error.value = friendlyError(err)
  } finally {
    clearTimeout(timer)
    if (request === loadRequest) loading.value = false
  }
}

async function loadMore() {
  const last = events.value[events.value.length - 1]
  if (!last || loading.value || loadingMore.value || !hasMore.value) return
  const request = loadRequest
  loadingMore.value = true
  loadMoreError.value = ''
  announcement.value = ''
  try {
    const page = await fetchPage({ at: last.at, id: last.id })
    if (request !== loadRequest) return
    const firstNew = events.value.length
    events.value = [...events.value, ...page.items]
    hasMore.value = page.more
    announcement.value = loadMoreAnnouncement(page.items.length, page.more)
    if (page.items.length) {
      await nextTick()
      // Foco no primeiro item novo para não perder a posição quando o botão some.
      const item = listEl.value?.children[firstNew] as HTMLElement | undefined
      if (item) {
        item.tabIndex = -1
        item.focus()
      }
    }
  } catch (err) {
    if (request === loadRequest) loadMoreError.value = friendlyError(err)
  } finally {
    if (request === loadRequest) loadingMore.value = false
  }
}

watch([() => props.orgId, () => props.projectId], () => {
  void loadInitial()
}, { immediate: true })
</script>

<template>
  <nav
    class="crumbs"
    aria-label="Localização"
  >
    <RouterLink :to="`/org/${orgId}/obras/${projectId}`">Voltar à obra</RouterLink>
  </nav>
  <main class="page page-wide page-after-crumbs">
    <PageStamp
      title="Histórico interno"
      :subtitle="projectName || undefined"
      :cells="allowed && !loading ? [{ label: 'Registros carregados', value: events.length }] : []"
    />
    <p
      v-if="allowed"
      class="hint"
    >
      Linha do tempo interna de auditoria desta obra (horário de Brasília). Visível somente para administradores e engenheiros.
    </p>
    <p
      v-if="allowed"
      class="hint"
    >
      Inclui as respostas dos itens de FVS (conforme, não conforme, não se aplica). Textos livres, como observações e justificativas, nunca são exibidos.
    </p>
    <div role="alert">
      <p
        v-if="error"
        class="error"
      >
        {{ error }}
      </p>
    </div>
    <button
      v-if="error && !loading"
      type="button"
      class="button button-secondary"
      @click="loadInitial"
    >
      Tentar de novo
    </button>
    <p
      class="loading"
      role="status"
      aria-live="polite"
    >
      {{ loading ? 'Carregando histórico interno…' : loadingMore ? 'Carregando mais registros…' : announcement }}
    </p>
    <template v-if="!loading && allowed">
      <p
        v-if="!events.length && !error"
        role="status"
      >
        Nenhum registro de auditoria encontrado para esta obra.
      </p>
      <ol
        v-else-if="events.length"
        ref="listEl"
        tabindex="-1"
        class="list list-spaced"
        aria-label="Linha do tempo interna de auditoria da obra"
      >
        <li
          v-for="item in events"
          :key="item.id"
        >
          <div class="row-main">
            <strong>{{ eventEntityLabel(item) }}</strong>
            <span class="row-meta">{{ summarizeChange(item) }}</span>
            <span class="row-meta">
              Por {{ actorDisplay(item.actor_name) }}
              <span aria-hidden="true">·</span>
              <time :datetime="item.at">{{ formatAuditDateTime(item.at) }}</time>
            </span>
          </div>
          <div class="row-aside">
            <span
              class="tag"
              :class="actionTagClass(resolveAction(item))"
            >{{ actionLabel(resolveAction(item)) }}</span>
          </div>
        </li>
      </ol>
      <div
        v-if="hasMore"
        class="actions"
      >
        <p
          v-if="loadMoreError"
          class="error"
          role="alert"
        >
          {{ loadMoreError }}
        </p>
        <button
          type="button"
          class="button button-secondary"
          :disabled="loadingMore"
          @click="loadMore"
        >
          {{ loadingMore ? 'Carregando…' : loadMoreError ? 'Tentar de novo' : 'Carregar mais' }}
        </button>
      </div>
    </template>
  </main>
</template>
