<script setup lang="ts">
// Linha do tempo do portal: a equipe (admin/engenheiro) escreve, agenda e publica avisos ao cliente.
// Publicada não muda: arquive e publique uma correção (o banco garante, gatilho publication_guard).
import { computed, ref, watch } from 'vue'
import { supabase } from '@/services/supabase'
import { errorMessage } from '@/shared/lib/errors'
import { formatDateTime } from '@/shared/lib/format'
import { uuidv7 } from '@/shared/lib/uuid'
import type { Enums, Tables } from '@/shared/types/database'
import PageStamp from '@/shared/ui/PageStamp.vue'
import { workspaceAccess } from '@/features/projects/access'
import { updateTypeDisplay } from '@/features/client-portal/labels'
import { listServicePhotos } from '@/features/photos/api'
import { buildTree, flatten } from '@/features/wbs/tree'
import { canArchive, canEdit, personalDataKinds, publishedAt, scheduleBecameNow, stateLabels, toLocalInput, updateState, type PublishMode } from './rules'

const props = defineProps<{ orgId: string; projectId: string }>()
type Update = Tables<'project_updates'>
type UpdateType = Enums<'project_update_type'>
const types: UpdateType[] = ['progress', 'milestone', 'photos', 'validation', 'issue', 'document', 'schedule', 'report',
  'delivery']

const project = ref<string | null>(null)
const edit = ref(false)
const rows = ref<Update[]>([])
const services = ref<{ id: string; name: string; visible_to_client: boolean }[]>([])
// Serviços (de avisos "Etapa validada") sem nenhuma foto visível ao cliente.
const withoutPhoto = ref<Set<string>>(new Set())
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const editingId = ref<string | null>(null)
const defaults = () => ({ type: 'progress' as UpdateType, title: '', body: '', wbsNodeId: '', mode: 'draft' as PublishMode,
  scheduledFor: '' })
const form = ref(defaults())
let loadRequest = 0
const serviceName = computed(() => new Map(services.value.map((s) =>
  [s.id, s.visible_to_client ? s.name : `${s.name} (oculto do cliente)`])))
// O portal só mostra o vínculo de serviço visível ao cliente; avisamos antes de salvar.
const hiddenService = computed(() => services.value.find((s) => s.id === form.value.wbsNodeId)?.visible_to_client === false)
// Só alerta (o telefone pode ser o da obra); publicar ou agendar pede confirmação.
const personalData = computed(() => personalDataKinds(form.value.title, form.value.body))
// Tipos que o cliente pode ler como aceite ou laudo: a tela lembra a ressalva a quem escreve.
const formalLooking = computed(() => form.value.type === 'validation' || form.value.type === 'delivery')

async function loadRows(request = loadRequest) {
  const { data, error: e } = await supabase.from('project_updates').select('*')
    .eq('organization_id', props.orgId).eq('project_id', props.projectId)
    .order('published_at', { ascending: false, nullsFirst: true }).order('created_at', { ascending: false })
  if (e) throw e
  if (request !== loadRequest) return
  rows.value = data
  await checkPhotos(data, request)
}

async function checkPhotos(list: Update[], request: number) {
  const ids = [...new Set(list.filter((r) => r.type === 'validation' && r.wbs_node_id && !r.archived_at)
    .map((r) => r.wbs_node_id as string))]
  const missing = new Set<string>()
  await Promise.all(ids.map(async (id) => {
    try { if (!(await listServicePhotos(id)).some((p) => p.visible_to_client)) missing.add(id) } catch { /* lembrete é só um apoio */ }
  }))
  if (request === loadRequest) withoutPhoto.value = missing
}

watch([() => props.orgId, () => props.projectId], async () => {
  const request = ++loadRequest
  project.value = null
  rows.value = []
  services.value = []
  withoutPhoto.value = new Set()
  notice.value = ''
  editingId.value = null
  form.value = defaults()
  error.value = ''
  loading.value = true
  try {
    const { data, error: e } = await supabase.from('projects').select('name, archived_at, status')
      .eq('organization_id', props.orgId).eq('id', props.projectId).maybeSingle()
    if (e) throw e
    if (request !== loadRequest) return
    edit.value = (await workspaceAccess(props.orgId)).edit && !!data && !data.archived_at
      && !['archived', 'cancelled'].includes(data.status)
    project.value = data?.name ?? null
    if (!data) return
    // A posição vale entre irmãos: a ordem da EAP vem da árvore (grupos incluídos), não de um order simples.
    const nodes = await supabase.from('wbs_nodes').select('id, name, visible_to_client, kind, parent_id, position, weight, active')
      .eq('organization_id', props.orgId).eq('project_id', props.projectId).eq('active', true)
    if (nodes.error) throw nodes.error
    if (request !== loadRequest) return
    services.value = flatten(buildTree(nodes.data)).map((i) => i.node).filter((n) => n.kind === 'service')
    await loadRows(request)
  } catch (err) { if (request === loadRequest) error.value = errorMessage(err) }
  finally { if (request === loadRequest) loading.value = false }
}, { immediate: true })

function startEdit(row: Update) {
  editingId.value = row.id
  const state = updateState(row)
  form.value = { type: row.type, title: row.title, body: row.body, wbsNodeId: row.wbs_node_id ?? '',
    mode: state === 'scheduled' ? 'schedule' : 'draft',
    scheduledFor: state === 'scheduled' ? toLocalInput(row.published_at) : '' }
  error.value = ''
  notice.value = ''
}

const notSaved = 'Não foi possível gravar: sem permissão ou a obra não aceita mais alterações. Recarregue a página.'

async function run(action: () => Promise<string | void>, done: string) {
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    done = (await action()) || done
    notice.value = done
    await loadRows().catch(() => { notice.value = `${done} A lista não foi atualizada; recarregue a página.` })
    return true
  } catch (err) {
    error.value = errorMessage(err)
    return false
  } finally { busy.value = false }
}

async function save() {
  const f = form.value
  if (!f.title.trim() || !f.body.trim()) { error.value = 'Preencha título e texto.'; return }
  const when = publishedAt(f.mode, f.scheduledFor)
  if ('error' in when) { error.value = when.error; return }
  const kinds = personalDataKinds(f.title, f.body)
  if (f.mode !== 'draft' && kinds.length && !window.confirm(`O aviso parece conter ${kinds.join(', ')}. `
    + 'O cliente verá esse dado no portal. Confirme que ele pode ser divulgado (por exemplo, o telefone da obra).')) return
  if (f.mode === 'now' && !window.confirm('Publicar agora? O cliente verá este aviso no portal e ele não poderá ser editado, só arquivado.')) return
  const fields = { type: f.type, title: f.title.trim(), body: f.body.trim(), wbs_node_id: f.wbsNodeId || null,
    published_at: when.value }
  const id = editingId.value
  const done = f.mode === 'now' ? 'Aviso publicado no portal.' : f.mode === 'schedule' ? 'Aviso agendado.' : 'Rascunho salvo.'
  const ok = await run(async () => {
    // select('id'): sem permissão a RLS devolve 0 linhas sem erro; aí avisamos em vez de mostrar sucesso.
    const { data, error: e } = id
      ? await supabase.from('project_updates').update(fields).eq('id', id).eq('organization_id', props.orgId)
        .eq('project_id', props.projectId).select('id, published_at')
      : await supabase.from('project_updates').insert({ ...fields, id: uuidv7(), organization_id: props.orgId,
        project_id: props.projectId }).select('id, published_at')
    if (e) throw e
    if (!data?.length) throw new Error(notSaved)
    // O servidor carimba "agora" o horário a menos de 5 min do relógio dele; com o aparelho atrasado,
    // um agendamento aceito aqui pode ter sido publicado na hora.
    if (f.mode === 'schedule' && scheduleBecameNow(when.value, data[0]?.published_at ?? null)) {
      return 'O relógio deste aparelho parece atrasado: o servidor publicou o aviso agora, no portal.'
    }
  }, done)
  if (ok) { editingId.value = null; form.value = defaults() }
}

async function archive(row: Update) {
  const published = updateState(row) === 'published'
  if (!window.confirm(published ? 'Arquivar? O aviso sai do portal do cliente. Para corrigir, publique um novo aviso.'
    : 'Arquivar? O aviso não será publicado.')) return
  await run(async () => {
    const { data, error: e } = await supabase.from('project_updates').update({ archived_at: new Date().toISOString() })
      .eq('id', row.id).eq('organization_id', props.orgId).eq('project_id', props.projectId).select('id')
    if (e) throw e
    if (!data?.length) throw new Error(notSaved)
  }, published ? 'Aviso arquivado. Ele não aparece mais no portal.' : 'Aviso arquivado. Ele não será publicado.')
  if (editingId.value === row.id) { editingId.value = null; form.value = defaults() }
}
</script>

<template>
  <nav
    class="crumbs"
    aria-label="Localização"
  >
    <RouterLink :to="`/org/${orgId}/obras/${projectId}`">Voltar à obra</RouterLink>
  </nav>
  <main class="page page-after-crumbs">
    <PageStamp
      title="Avisos ao cliente"
      :cells="project ? [{ label: 'Obra', value: project }] : []"
    />
    <p>Os avisos publicados aparecem na linha do tempo do portal do cliente. Depois de publicados, não são editados: arquive e publique uma correção.</p>
    <p
      v-if="error"
      class="error"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="notice"
      class="notice"
      role="status"
    >
      {{ notice }}
    </p>
    <p
      v-if="loading"
      role="status"
    >
      Carregando avisos…
    </p>
    <template v-else-if="project">
      <form
        v-if="edit"
        aria-labelledby="aviso-form"
        @submit.prevent="save"
      >
        <fieldset :disabled="busy">
          <legend id="aviso-form">
            {{ editingId ? 'Editar aviso' : 'Novo aviso' }}
          </legend>
          <label>Tipo
            <select v-model="form.type">
              <option
                v-for="t in types"
                :key="t"
                :value="t"
              >{{ updateTypeDisplay(t).label }}</option>
            </select>
          </label>
          <p
            v-if="formalLooking"
            class="hint"
          >
            Aviso informativo; não substitui laudo, ART/RRT/TRT nem aceite formal.
          </p>
          <p
            v-if="form.type === 'validation'"
            class="hint"
            data-testid="lembrete-fotografia"
          >
            Registrar e publicar a fotografia: antes de publicar este aviso, registre a fotografia de progresso na
            <RouterLink :to="`/org/${orgId}/obras/${projectId}/eap`">EAP</RouterLink>, para o cliente ver o avanço
            validado junto com o aviso.
          </p>
          <label>Título <input
            v-model="form.title"
            maxlength="240"
            required
          ></label>
          <label>Texto ao cliente <textarea
            v-model="form.body"
            rows="4"
            maxlength="8000"
            aria-describedby="aviso-dica"
            required
          /></label>
          <p
            id="aviso-dica"
            class="hint"
          >
            Linguagem simples, sem prometer conformidade ou garantia. Não inclua dados pessoais (CPF, telefone, e-mail,
            endereço, nomes de trabalhadores ou de terceiros). Se o perfil de quem escreve tiver nome, ele aparece no portal do cliente.
          </p>
          <p
            v-if="personalData.length"
            class="hint"
            role="status"
          >
            O texto parece conter {{ personalData.join(', ') }}. Revise antes de publicar: o cliente verá esse dado.
          </p>
          <label>Serviço (opcional)
            <select v-model="form.wbsNodeId">
              <option value="">Nenhum</option>
              <option
                v-for="s in services"
                :key="s.id"
                :value="s.id"
              >{{ s.visible_to_client ? s.name : `${s.name} (oculto do cliente)` }}</option>
            </select>
          </label>
          <p
            v-if="hiddenService"
            class="hint"
            role="status"
          >
            Este serviço está oculto do cliente: o aviso aparece no portal, mas sem o nome do serviço.
          </p>
          <fieldset>
            <legend>Quando publicar</legend>
            <label><input
              v-model="form.mode"
              type="radio"
              name="aviso-modo"
              value="draft"
            > Guardar como rascunho</label>
            <label><input
              v-model="form.mode"
              type="radio"
              name="aviso-modo"
              value="now"
            > Publicar agora</label>
            <label><input
              v-model="form.mode"
              type="radio"
              name="aviso-modo"
              value="schedule"
            > Agendar</label>
          </fieldset>
          <label v-if="form.mode === 'schedule'">Publicar em <input
            v-model="form.scheduledFor"
            type="datetime-local"
            required
          ></label>
          <button>Salvar aviso</button>
          <button
            v-if="editingId"
            type="button"
            class="button-secondary"
            @click="editingId = null; form = defaults()"
          >
            Cancelar edição
          </button>
        </fieldset>
      </form>
      <p v-if="!rows.length">
        Nenhum aviso ainda.
      </p>
      <ul
        v-else
        class="list"
      >
        <li
          v-for="row in rows"
          :key="row.id"
        >
          <div class="row-main">
            <strong>{{ row.title }}</strong>
            <span class="row-meta">{{ updateTypeDisplay(row.type).label }}
              <template v-if="row.wbs_node_id"> · {{ serviceName.get(row.wbs_node_id) ?? 'serviço' }}</template>
              <template v-if="row.published_at"> · {{ formatDateTime(row.published_at) }}</template>
            </span>
            <span
              v-if="row.type === 'validation' && row.wbs_node_id && withoutPhoto.has(row.wbs_node_id) && !row.archived_at"
              class="hint"
              role="status"
            >Este serviço ainda não tem foto publicada ao cliente.</span>
            <span class="update-body">{{ row.body }}</span>
          </div>
          <div class="row-aside">
            <span class="tag">{{ stateLabels[updateState(row)] }}</span>
            <button
              v-if="edit && canEdit(row)"
              type="button"
              class="button-secondary"
              :disabled="busy"
              :aria-label="`Editar aviso ${row.title}`"
              @click="startEdit(row)"
            >
              Editar
            </button>
            <button
              v-if="edit && canArchive(row)"
              type="button"
              class="button-secondary"
              :disabled="busy"
              :aria-label="`Arquivar aviso ${row.title}`"
              @click="archive(row)"
            >
              Arquivar
            </button>
          </div>
        </li>
      </ul>
    </template>
    <p v-else-if="!error">
      Obra não encontrada.
    </p>
  </main>
</template>

<style scoped>
.update-body { white-space: pre-line; }
</style>
