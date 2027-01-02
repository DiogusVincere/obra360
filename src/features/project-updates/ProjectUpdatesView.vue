<script setup lang="ts">
// Linha do tempo do portal: a equipe (admin/engenheiro) escreve, agenda e publica avisos ao cliente.
// Publicada não muda: arquive e publique uma correção (o banco garante, gatilho publication_guard).
import { computed, nextTick, ref, watch } from 'vue'
import { supabase } from '@/services/supabase'
import { errorMessage } from '@/shared/lib/errors'
import { LEAVE_MESSAGE, trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import { formatDateTime } from '@/shared/lib/format'
import { readAllPages } from '@/shared/lib/pages'
import { uuidv7 } from '@/shared/lib/uuid'
import type { Enums, Tables } from '@/shared/types/database'
import ConfirmDialog from '@/shared/ui/ConfirmDialog.vue'
import PageStamp from '@/shared/ui/PageStamp.vue'
import { workspaceAccess } from '@/features/projects/access'
import { updateTypeDisplay } from '@/features/client-portal/labels'
import { listServicePhotos } from '@/features/photos/api'
import { buildTree, flatten } from '@/features/wbs/tree'
import {
  canArchive, canEdit, datePrefix, formalTypes, joinList, legalDisclaimer, personalDataKinds, photoReminder, publishedAt,
  scheduleBecameNow, shortTitle, stateLabels, submitLabels, toLocalInput, updateState, validateUpdate, type FieldErrors,
  type PublishMode,
} from './rules'

const props = defineProps<{ orgId: string; projectId: string }>()
type Update = Tables<'project_updates'>
type UpdateType = Enums<'project_update_type'>
const types: UpdateType[] = ['progress', 'milestone', 'photos', 'validation', 'issue', 'document', 'schedule', 'report',
  'delivery']

const project = ref<string | null>(null)
const edit = ref(false)
const rows = ref<Update[]>([])
const publishedDates = ref(new Map<string, string | null>())
const services = ref<{ id: string; name: string; visible_to_client: boolean }[]>([])
// Serviços (de avisos "Etapa validada") sem nenhuma foto visível ao cliente.
const withoutPhoto = ref<Set<string>>(new Set())
const loading = ref(false)
const busy = ref(false)
const error = ref('')
// A leitura dos avisos falhou: a lista vazia não quer dizer que não há avisos.
const loadFailed = ref(false)
const notice = ref('')
const editingId = ref<string | null>(null)
let newId: string | null = null
const defaults = () => ({ type: 'progress' as UpdateType, title: '', body: '', wbsNodeId: '', mode: 'draft' as PublishMode,
  scheduledFor: '' })
const form = ref(defaults())
const markSaved = trackUnsavedForm(() => form.value)
let loadRequest = 0
const serviceName = computed(() => new Map(services.value.map((s) =>
  [s.id, s.visible_to_client ? s.name : `${s.name} (oculto do cliente)`])))
// O portal só mostra o vínculo de serviço visível ao cliente; avisamos antes de salvar.
const hiddenService = computed(() => services.value.find((s) => s.id === form.value.wbsNodeId)?.visible_to_client === false)
// Só alerta (o telefone pode ser o da obra); publicar ou agendar pede confirmação.
const personalData = computed(() => personalDataKinds(form.value.title, form.value.body))
// Tipos que o cliente pode ler como aceite ou laudo: a tela lembra a ressalva a quem escreve.
const formalLooking = computed(() => formalTypes.includes(form.value.type))
const fieldErrors = ref<FieldErrors>({})
const errorList = computed(() => Object.values(fieldErrors.value))
const listHeading = ref<HTMLElement | null>(null)
const typeField = ref<HTMLElement | null>(null)
const fieldRefs: Record<keyof FieldErrors, ReturnType<typeof ref<HTMLElement | null>>> = {
  title: ref(null), body: ref(null), scheduledFor: ref(null),
}
// Confirmação única (substitui window.confirm): quem chama aguarda true/false.
const dialog = ref<{ title: string; confirmLabel: string; cancelLabel: string; messages: string[] } | null>(null)
let dialogResult: ((ok: boolean) => void) | null = null
function ask(options: NonNullable<typeof dialog.value>): Promise<boolean> {
  dialog.value = options
  return new Promise((resolve) => { dialogResult = resolve })
}
function answer(ok: boolean) {
  dialog.value = null
  dialogResult?.(ok)
  dialogResult = null
}
// Alvo de foco estável quando o botão focado some (arquivar, cancelar, salvar).
async function focusList() {
  await nextTick()
  listHeading.value?.focus()
}
function resetForm() {
  editingId.value = null
  newId = null
  form.value = defaults()
  markSaved()
  fieldErrors.value = {}
}

function publishedRows() {
  return supabase.from('project_updates').select('id, published_at')
    .eq('organization_id', props.orgId).eq('project_id', props.projectId)
    .is('archived_at', null).lte('published_at', 'now')
}

function publicationCutoff(row: Update) {
  // A data só conta como alcançada se a mesma versão apareceu na consulta ao servidor.
  return row.published_at && publishedDates.value.get(row.id) === row.published_at
    ? Date.parse(row.published_at) : Number.NEGATIVE_INFINITY
}

async function loadRows(request = loadRequest) {
  try {
    const [data, published] = await Promise.all([
      readAllPages((from, to) => supabase.from('project_updates').select('*').eq('organization_id', props.orgId)
        .eq('project_id', props.projectId).order('published_at', { ascending: false, nullsFirst: true })
        .order('created_at', { ascending: false }).order('id').range(from, to)),
      readAllPages((from, to) => publishedRows().order('published_at', { ascending: false })
        .order('created_at', { ascending: false }).order('id').range(from, to)),
    ])
    if (request !== loadRequest) return
    publishedDates.value = new Map(published.map((row) => [row.id, row.published_at]))
    rows.value = data
    loadFailed.value = false
  } catch (err) {
    // Sem a lista nova, "Nenhum aviso ainda" não vale (mesmo que a lista na tela esteja vazia).
    if (request === loadRequest) loadFailed.value = true
    throw err
  }
  await checkPhotos(rows.value, request)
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
  resetForm()
  error.value = ''
  loadFailed.value = false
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
    const nodes = await readAllPages((from, to) => supabase.from('wbs_nodes')
      .select('id, name, visible_to_client, kind, parent_id, position, weight, active')
      .eq('organization_id', props.orgId).eq('project_id', props.projectId).eq('active', true).order('id').range(from, to))
    if (request !== loadRequest) return
    services.value = flatten(buildTree(nodes)).map((i) => i.node).filter((n) => n.kind === 'service')
    await loadRows(request)
  } catch (err) { if (request === loadRequest) { error.value = errorMessage(err); loadFailed.value = true } }
  finally { if (request === loadRequest) loading.value = false }
}, { immediate: true })

async function startEdit(row: Update) {
  if (editingId.value === row.id) return
  if (markSaved.dirty()
    && !(await ask({ title: LEAVE_MESSAGE, confirmLabel: 'Descartar', cancelLabel: 'Voltar e revisar', messages: [] }))) return
  newId = null
  editingId.value = row.id
  const state = updateState(row, publicationCutoff(row))
  form.value = { type: row.type, title: row.title, body: row.body, wbsNodeId: row.wbs_node_id ?? '',
    mode: state === 'scheduled' ? 'schedule' : 'draft',
    scheduledFor: state === 'scheduled' ? toLocalInput(row.published_at) : '' }
  markSaved()
  error.value = ''
  notice.value = ''
  fieldErrors.value = {}
  await nextTick()
  typeField.value?.focus()
  typeField.value?.scrollIntoView?.({ block: 'center' })
}

const notSaved = 'Não foi possível salvar: sem permissão ou a obra não aceita mais alterações. Recarregue a página.'

function samePublication(requested: string | null, saved: Pick<Update, 'published_at' | 'created_at'>) {
  if (requested === null || saved.published_at === null) return requested === saved.published_at
  const stampedOnInsert = saved.published_at === saved.created_at
  if (requested === 'now') return stampedOnInsert
  const difference = Math.abs(Date.parse(requested) - Date.parse(saved.published_at))
  // Um agendamento dentro da janela do gatilho pode ter sido publicado na própria inserção.
  return difference === 0 || (stampedOnInsert && difference <= 5 * 60_000)
}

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
  if (busy.value || dialog.value) return
  const f = form.value
  const errors = validateUpdate(f)
  fieldErrors.value = errors
  const first = (['title', 'body', 'scheduledFor'] as const).find((k) => errors[k])
  if (first) {
    error.value = ''
    await nextTick()
    fieldRefs[first].value?.focus()
    return
  }
  const kinds = f.mode === 'draft' ? [] : personalDataKinds(f.title, f.body)
  const needsPhoto = f.mode !== 'draft' && f.type === 'validation'
  if (f.mode === 'now' || kinds.length || needsPhoto) {
    const messages: string[] = []
    if (kinds.length) messages.push(`O aviso parece conter ${joinList(kinds)}. O cliente verá esse dado no portal. `
      + 'Confirme que ele pode ser divulgado (por exemplo, o telefone da obra).')
    if (needsPhoto) messages.push(photoReminder)
    if (f.mode === 'now') messages.push('O cliente verá este aviso no portal e ele não poderá ser editado, só arquivado.')
    const ok = await ask({ title: f.mode === 'now' ? 'Publicar agora?' : f.mode === 'schedule' ? 'Agendar publicação?' : 'Confirmar?',
      confirmLabel: submitLabels[f.mode].label, cancelLabel: 'Voltar e revisar', messages })
    if (!ok) return
  }
  const when = publishedAt(f.mode, f.scheduledFor)
  if ('error' in when) {
    notice.value = ''
    error.value = ''
    fieldErrors.value = { scheduledFor: when.error }
    await nextTick()
    fieldRefs.scheduledFor.value?.focus()
    return
  }
  const fields = { type: f.type, title: f.title.trim(), body: f.body.trim(), wbs_node_id: f.wbsNodeId || null,
    published_at: when.value }
  const id = editingId.value
  const targetId = id ?? (newId ??= uuidv7())
  const done = f.mode === 'now' ? 'Aviso publicado no portal.' : f.mode === 'schedule' ? 'Aviso agendado.' : 'Rascunho salvo.'
  const ok = await run(async () => {
    const { data, error: e } = id
      ? await supabase.from('project_updates').update(fields).eq('id', id).eq('organization_id', props.orgId)
        .eq('project_id', props.projectId).is('archived_at', null).select('id, published_at')
      : await supabase.from('project_updates').insert({ ...fields, id: targetId, organization_id: props.orgId,
        project_id: props.projectId }).select('id, published_at')
    if (e && (id || e.code !== '23505')) throw e
    let saved = data?.[0]
    if (!saved) {
      const { data: existing, error: lookupError } = await supabase.from('project_updates')
        .select('id, type, title, body, wbs_node_id, published_at, archived_at, created_at')
        .eq('id', targetId).eq('organization_id', props.orgId).eq('project_id', props.projectId).maybeSingle()
      if (lookupError) throw lookupError
      if (existing?.archived_at) throw new Error('Este aviso foi arquivado. O texto continua no formulário.')
      // Uma repetição só confirma a inserção anterior se o mesmo conteúdo já estiver gravado.
      if (!e || !existing || existing.type !== fields.type || existing.title !== fields.title
        || existing.body !== fields.body || existing.wbs_node_id !== fields.wbs_node_id
        || !samePublication(when.value, existing)) {
        if (!e || !existing) throw e ?? new Error(notSaved)
        await loadRows()
        // O id já foi usado: o próximo envio troca o aviso gravado ou, se ele já saiu no portal, cria outro.
        newId = null
        const stored = rows.value.find((r) => r.id === targetId)
        if (stored && canEdit(stored, publicationCutoff(stored))) {
          editingId.value = targetId
          throw new Error('Este aviso já tinha sido gravado antes, com outro conteúdo. Para trocar pelo que está na tela, salve de novo.')
        }
        throw new Error('Este aviso já tinha sido publicado antes, com outro conteúdo: confira na lista. Se salvar de novo, sai um segundo aviso.')
      }
      saved = existing
    }
    const publishedInstead = f.mode === 'schedule' && scheduleBecameNow(when.value, saved.published_at)
    if (f.mode === 'now' || publishedInstead) {
      const { data: visible, error: visibilityError } = await publishedRows().eq('id', saved.id).maybeSingle()
      if (visibilityError) throw visibilityError
      if (!visible || visible.published_at !== saved.published_at) {
        throw new Error('O aviso foi salvo, mas a publicação no portal não pôde ser confirmada.')
      }
    }
    if (publishedInstead) {
      return 'O relógio deste aparelho parece atrasado: o servidor publicou o aviso agora, no portal.'
    }
  }, done)
  if (ok) { resetForm(); await focusList() }
}

async function archive(row: Update) {
  const published = updateState(row, publicationCutoff(row)) === 'published'
  const messages = [published ? 'O aviso sai do portal do cliente. Para corrigir, publique um novo aviso.'
    : 'O aviso não será publicado.']
  if (editingId.value === row.id && markSaved.dirty()) messages.push('O que você digitou neste aviso e não salvou será descartado.')
  const confirmed = await ask({ title: 'Arquivar este aviso?', confirmLabel: 'Arquivar aviso', cancelLabel: 'Manter aviso', messages })
  if (!confirmed) return
  const ok = await run(async () => {
    const { data, error: e } = await supabase.from('project_updates').update({ archived_at: new Date().toISOString() })
      .eq('id', row.id).eq('organization_id', props.orgId).eq('project_id', props.projectId).select('id')
    if (e) throw e
    if (!data?.length) throw new Error(notSaved)
  }, published ? 'Aviso arquivado. Ele não aparece mais no portal.' : 'Aviso arquivado. Ele não será publicado.')
  if (!ok) return
  if (editingId.value === row.id) resetForm()
  await focusList()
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
    <p>Os avisos publicados aparecem na linha do tempo do portal do cliente. Depois de publicados, não podem ser editados: arquive e publique uma correção.</p>
    <div role="alert">
      <p
        v-if="error"
        class="error"
      >
        {{ error }}
      </p>
    </div>
    <div
      role="status"
      aria-live="polite"
    >
      <p
        v-if="notice"
        class="notice"
      >
        {{ notice }}
      </p>
      <p v-if="loading">
        Carregando avisos…
      </p>
    </div>
    <template v-if="!loading && project">
      <form
        v-if="edit"
        aria-labelledby="aviso-form"
        novalidate
        @submit.prevent="save"
      >
        <fieldset :disabled="busy">
          <legend id="aviso-form">
            {{ editingId ? 'Editar aviso' : 'Novo aviso' }}
          </legend>
          <div
            v-if="errorList.length"
            class="error"
            role="alert"
            data-testid="resumo-erros"
          >
            <p>Corrija {{ errorList.length === 1 ? 'este campo' : 'estes campos' }} antes de continuar:</p>
            <ul>
              <li
                v-for="msg in errorList"
                :key="msg"
              >
                {{ msg }}
              </li>
            </ul>
          </div>
          <label for="aviso-tipo">Tipo</label>
          <select
            id="aviso-tipo"
            ref="typeField"
            v-model="form.type"
          >
            <option
              v-for="t in types"
              :key="t"
              :value="t"
            >
              {{ updateTypeDisplay(t).label }}
            </option>
          </select>
          <div
            role="status"
            aria-live="polite"
          >
            <p
              v-if="formalLooking"
              class="warning"
              data-testid="ressalva-legal"
            >
              <strong>Atenção:</strong> {{ legalDisclaimer }}
            </p>
          </div>
          <p
            v-if="form.type === 'validation'"
            class="warning"
            data-testid="lembrete-fotografia"
          >
            <strong>Atenção:</strong> {{ photoReminder }} Registre a fotografia de progresso na
            <RouterLink
              class="touch-link"
              :to="`/org/${orgId}/obras/${projectId}/eap`"
            >
              EAP
            </RouterLink>
            e não escreva no texto que o percentual já mudou. A publicação não é bloqueada.
          </p>
          <label for="aviso-titulo">Título</label>
          <input
            id="aviso-titulo"
            :ref="(el) => (fieldRefs.title.value = el as HTMLElement | null)"
            v-model="form.title"
            maxlength="240"
            required
            aria-required="true"
            :aria-invalid="fieldErrors.title ? 'true' : undefined"
            :aria-describedby="fieldErrors.title ? 'erro-titulo' : undefined"
          >
          <p
            v-if="fieldErrors.title"
            id="erro-titulo"
            class="error"
          >
            {{ fieldErrors.title }}
          </p>
          <label for="aviso-texto">Texto ao cliente</label>
          <textarea
            id="aviso-texto"
            :ref="(el) => (fieldRefs.body.value = el as HTMLElement | null)"
            v-model="form.body"
            rows="4"
            maxlength="8000"
            required
            aria-required="true"
            :aria-invalid="fieldErrors.body ? 'true' : undefined"
            :aria-describedby="fieldErrors.body ? 'aviso-dica erro-texto' : 'aviso-dica'"
          />
          <p
            v-if="fieldErrors.body"
            id="erro-texto"
            class="error"
          >
            {{ fieldErrors.body }}
          </p>
          <p
            id="aviso-dica"
            class="hint"
          >
            Linguagem simples, sem prometer conformidade ou garantia. Não inclua dados pessoais (CPF, telefone, e-mail,
            endereço, nomes de trabalhadores ou de terceiros). O nome de quem escreve, se estiver no perfil, aparece no portal do cliente.
          </p>
          <div
            role="status"
            aria-live="polite"
          >
            <p
              v-if="personalData.length"
              class="warning"
              data-testid="alerta-lgpd"
            >
              <strong>Atenção:</strong> dado pessoal. O texto parece conter {{ joinList(personalData) }}. Revise antes de publicar: o cliente verá esse dado.
            </p>
          </div>
          <label for="aviso-servico">Serviço (opcional)</label>
          <select
            id="aviso-servico"
            v-model="form.wbsNodeId"
          >
            <option value="">
              Nenhum
            </option>
            <option
              v-for="s in services"
              :key="s.id"
              :value="s.id"
            >
              {{ s.visible_to_client ? s.name : `${s.name} (oculto do cliente)` }}
            </option>
          </select>
          <div
            role="status"
            aria-live="polite"
          >
            <p
              v-if="hiddenService"
              class="warning"
              data-testid="alerta-servico-oculto"
            >
              <strong>Atenção:</strong> serviço oculto do cliente. O aviso aparece no portal, mas sem o nome do serviço.
            </p>
          </div>
          <fieldset>
            <legend>Quando publicar</legend>
            <label class="check radio"><input
              v-model="form.mode"
              type="radio"
              name="aviso-modo"
              value="draft"
            > Guardar como rascunho</label>
            <label class="check radio"><input
              v-model="form.mode"
              type="radio"
              name="aviso-modo"
              value="now"
            > Publicar agora</label>
            <label class="check radio"><input
              v-model="form.mode"
              type="radio"
              name="aviso-modo"
              value="schedule"
            > Agendar</label>
          </fieldset>
          <template v-if="form.mode === 'schedule'">
            <label for="aviso-data">Publicar em</label>
            <input
              id="aviso-data"
              :ref="(el) => (fieldRefs.scheduledFor.value = el as HTMLElement | null)"
              v-model="form.scheduledFor"
              type="datetime-local"
              required
              aria-required="true"
              :aria-invalid="fieldErrors.scheduledFor ? 'true' : undefined"
              :aria-describedby="fieldErrors.scheduledFor ? 'aviso-data-dica erro-data' : 'aviso-data-dica'"
            >
            <p
              id="aviso-data-dica"
              class="hint"
            >
              Data e hora no horário de Brasília.
            </p>
            <p
              v-if="fieldErrors.scheduledFor"
              id="erro-data"
              class="error"
            >
              {{ fieldErrors.scheduledFor }}
            </p>
          </template>
          <button>{{ busy ? submitLabels[form.mode].busy : submitLabels[form.mode].label }}</button>
          <button
            v-if="editingId"
            type="button"
            class="button-secondary"
            @click="resetForm(); focusList()"
          >
            Cancelar edição
          </button>
        </fieldset>
      </form>
      <h2
        id="lista-avisos"
        ref="listHeading"
        tabindex="-1"
      >
        Avisos da obra
      </h2>
      <p v-if="!rows.length && !loadFailed">
        Nenhum aviso ainda.
      </p>
      <ul
        v-else-if="rows.length"
        class="list"
        aria-labelledby="lista-avisos"
      >
        <li
          v-for="row in rows"
          :key="row.id"
        >
          <div class="row-main">
            <h3 class="row-title">
              {{ row.title }}
            </h3>
            <span class="row-meta">{{ updateTypeDisplay(row.type).label }}
              <template v-if="row.wbs_node_id"> · {{ serviceName.get(row.wbs_node_id) ?? 'serviço' }}</template>
              <template v-if="row.published_at">
                · {{ row.archived_at ? '' : datePrefix(row.published_at, publicationCutoff(row)) }} {{ formatDateTime(row.published_at) }}
              </template>
            </span>
            <span
              v-if="row.type === 'validation' && row.wbs_node_id && withoutPhoto.has(row.wbs_node_id) && !row.archived_at"
              class="hint"
            >Este serviço ainda não tem foto publicada ao cliente.</span>
            <span class="update-body">{{ row.body }}</span>
          </div>
          <div class="row-aside">
            <span class="tag">{{ stateLabels[updateState(row, publicationCutoff(row))] }}</span>
            <button
              v-if="edit && canEdit(row, publicationCutoff(row))"
              type="button"
              class="button-secondary"
              :disabled="busy"
              :aria-label="`Editar aviso ${shortTitle(row.title)}`"
              @click="startEdit(row)"
            >
              Editar
            </button>
            <button
              v-if="edit && canArchive(row)"
              type="button"
              class="button-secondary"
              :disabled="busy"
              :aria-label="`Arquivar aviso ${shortTitle(row.title)}`"
              @click="archive(row)"
            >
              Arquivar
            </button>
          </div>
        </li>
      </ul>
    </template>
    <p v-else-if="!loading && !error">
      Obra não encontrada.
    </p>
    <ConfirmDialog
      return-focus="#lista-avisos"
      :open="!!dialog"
      :title="dialog?.title ?? ''"
      :confirm-label="dialog?.confirmLabel ?? ''"
      :cancel-label="dialog?.cancelLabel ?? ''"
      @confirm="answer(true)"
      @cancel="answer(false)"
    >
      <p
        v-for="m in dialog?.messages ?? []"
        :key="m"
      >
        {{ m }}
      </p>
    </ConfirmDialog>
  </main>
</template>

<style scoped>
.update-body { white-space: pre-line; }
.row-title { margin: 0; font-size: 1rem; }
.radio input[type="radio"] {
  flex: none; width: 1.25rem; height: 1.25rem; min-height: 0; margin: 0 0.625rem 0 0; accent-color: var(--nanquim);
}
.touch-link { display: inline-flex; align-items: center; justify-content: center; min-width: 2.75rem; min-height: 2.75rem; }
</style>
