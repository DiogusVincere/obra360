<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { supabase } from '@/services/supabase'
import { errorMessage } from '@/shared/lib/errors'
import { LEAVE_MESSAGE, trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import { uuidv7 } from '@/shared/lib/uuid'
import { rememberFocus } from '@/shared/lib/focus'
import { formatDate } from '@/shared/lib/format'
import type { Tables } from '@/shared/types/database'
import { workspaceAccess } from '@/features/projects/access'
import { documentStorage } from '@/features/projects/storage'
import PageStamp from '@/shared/ui/PageStamp.vue'

const props = defineProps<{ orgId: string; projectId: string }>()
type Responsibility = Tables<'technical_responsibilities'>
const activities: Record<Responsibility['activities'][number], string> = {
  design_architecture: 'Projeto arquitetônico', design_structure: 'Projeto estrutural',
  design_installations: 'Projeto de instalações', execution: 'Execução', supervision: 'Fiscalização',
  technical_direction: 'Direção técnica', report: 'Laudo', consulting: 'Consultoria',
}
const statuses: Record<Responsibility['status'], string> = { active: 'Ativa', closed: 'Baixada', replaced: 'Substituída', cancelled: 'Cancelada' }
const statusDates = { closed: 'Baixada em', replaced: 'Substituída em', cancelled: 'Cancelada em' }
const councils: Record<Responsibility['type'], Responsibility['council'][]> = { ART: ['CREA'], RRT: ['CAU'], TRT: ['CRT', 'CFT'] }
const federativeUnits = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')
const defaults = () => ({
  type: 'ART' as Responsibility['type'], council: 'CREA' as Responsibility['council'],
  number: '', professional_name: '', uf: '', registered_on: '', closed_on: '',
  status: 'active' as Responsibility['status'], activities: [] as Responsibility['activities'], parent_id: '',
})
const form = ref(defaults())
const project = ref<string | null>(null)
const rows = ref<Responsibility[]>([])
const editing = ref<Responsibility | null>(null)
const showForm = ref(false)
const edit = ref(false)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
// Campo do erro de validação: fica marcado como inválido, ligado à mensagem, e recebe o foco.
type Field = 'activities' | 'uf' | 'closed_on' | 'pdf'
const invalid = ref<Field | ''>('')
const fieldIds: Record<Field, string> = { activities: 'tr-activity-0', uf: 'tr-uf', closed_on: 'tr-closed-on', pdf: 'tr-pdf' }
const fieldError = (field: Field): { 'aria-invalid'?: 'true'; 'aria-describedby'?: string } => invalid.value === field
  ? { 'aria-invalid': 'true', 'aria-describedby': 'tr-error' } : {}
function fail(field: Field, message: string): never {
  invalid.value = field
  throw new Error(message)
}
const fileInput = ref<HTMLInputElement>()
const formEl = ref<HTMLFormElement>()
const uploaded = ref<string | null>(null)

function registrationDate(value: string) {
  const date = new Date(`${value}T12:00:00Z`)
  return Number.isNaN(date.getTime()) ? '—' : formatDate(date)
}
const existingVersion = ref('')
// O título do documento nasce de tipo e número: mudando um deles, o PDF já enviado não vale mais e o campo volta a aceitar o arquivo.
// shortcut: o documento com o título antigo fica sem registro (a tela não apaga evidência); a revisão técnica o arquiva se quiser.
watch(() => `${form.value.type} ${form.value.number.trim()}`, () => { uploaded.value = null })
// O arquivo escolhido no aparelho também conta: trocar de registro sem perguntar apagaria a escolha.
const markSaved = trackUnsavedForm(() => [form.value, existingVersion.value, fileInput.value?.files?.length ?? 0], () => showForm.value)
const availablePdfs = ref<{ id: string; documentId: string; label: string }[]>([])
// Tipo ou número mudaram: o PDF do registro antigo sai da lista.
const offeredPdfs = computed(() => {
  const old = editing.value
  const renamed = !!old && (form.value.type !== old.type || form.value.number.trim() !== old.number)
  if (!renamed) return availablePdfs.value
  // Toda versão do documento do registro antigo é comprovante dele, não só a vinculada.
  const oldDocument = availablePdfs.value.find((pdf) => pdf.id === old.document_version_id)?.documentId
  return availablePdfs.value.filter((pdf) => pdf.id !== old.document_version_id && (!oldDocument || pdf.documentId !== oldDocument))
})
// Escolha que saiu da lista (o número mudou): zera, para o campo de arquivo voltar a valer e a mensagem de erro ter onde agir.
watch(offeredPdfs, (list) => { if (existingVersion.value && !list.some((pdf) => pdf.id === existingVersion.value)) existingVersion.value = '' })

async function loadRows() {
  const { data, error } = await supabase.from('technical_responsibilities').select('*')
    .eq('organization_id', props.orgId).eq('project_id', props.projectId).order('registered_on', { ascending: false })
  if (error) throw error
  rows.value = data
  if (edit.value) {
    const pdfs = await supabase.from('documents').select('id, title, document_versions!document_versions_document_fk(id, version)')
      .eq('organization_id', props.orgId).eq('project_id', props.projectId)
      .eq('category', 'technical_responsibility').is('archived_at', null).order('title')
    if (pdfs.error) throw pdfs.error
    availablePdfs.value = pdfs.data.flatMap((doc) => doc.document_versions.map((v) => ({ id: v.id, documentId: doc.id, label: `${doc.title} · versão ${v.version}` })))
  }
}

// Rede que cai sem o aparelho perceber: o pedido não falha nem responde, e "Carregando" ficaria para sempre (como em Relatórios).
const LOAD_TIMEOUT_MS = 15_000
let loadRequest = 0
watch([() => props.orgId, () => props.projectId], async () => {
  const request = ++loadRequest
  const late = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('O servidor não respondeu. Confira a internet e tente novamente.')), LOAD_TIMEOUT_MS)
  })
  project.value = null
  rows.value = []
  availablePdfs.value = []
  showForm.value = false
  error.value = ''
  loading.value = true
  try {
    const { data, error } = await Promise.race([supabase.from('projects').select('name, archived_at, status')
      .eq('organization_id', props.orgId).eq('id', props.projectId).maybeSingle(), late])
    if (error) throw error
    const access = await Promise.race([workspaceAccess(props.orgId), late])
    // Resposta de outra obra (a tela trocou) ou que chegou depois do prazo é descartada.
    if (request !== loadRequest) return
    edit.value = access.edit && !!data && !data.archived_at && data.status !== 'archived'
    project.value = data?.name ?? null
    if (data) await Promise.race([loadRows(), late])
  } catch (err) {
    if (request === loadRequest) {
      loadRequest++
      error.value = errorMessage(err)
      loading.value = false
    }
  } finally { if (request === loadRequest) loading.value = false }
}, { immediate: true })

// Id do registro novo, gerado uma vez por formulário: repetir depois de perder a resposta não cria outro registro.
let newId = ''

function open(row?: Responsibility) {
  // Trocar de registro ou abrir um novo descartaria o que foi digitado: pergunta antes.
  if (markSaved.dirty() && !window.confirm(LEAVE_MESSAGE)) return
  newId = uuidv7()
  form.value = row ? {
    type: row.type, council: row.council, number: row.number, professional_name: row.professional_name, uf: row.uf,
    registered_on: row.registered_on, closed_on: row.closed_on ?? '', status: row.status, activities: [...row.activities],
    parent_id: row.parent_id ?? '',
  } : defaults()
  if (fileInput.value) fileInput.value.value = ''
  editing.value = row ?? null
  uploaded.value = null
  existingVersion.value = ''
  markSaved()
  showForm.value = true
  error.value = ''
  invalid.value = ''
  notice.value = ''
}

async function save() {
  // O formulário trava durante a gravação e some ao salvar: o foco volta ao botão ou, sem ele, ao aviso de resultado.
  const back = rememberFocus(() => document.getElementById('tr-notice'))
  busy.value = true
  error.value = ''
  notice.value = ''
  invalid.value = ''
  try {
    const f = form.value
    const file = fileInput.value?.files?.[0]
    if (!f.activities.length) fail('activities', 'Selecione ao menos uma atividade.')
    const uf = f.uf.trim().toUpperCase()
    if (!federativeUnits.includes(uf)) fail('uf', 'Selecione uma UF.')
    if (f.status !== 'active' && f.closed_on && f.closed_on < f.registered_on) fail('closed_on', 'Confira a data da mudança de situação.')
    // Tipo ou número mudaram e nenhum PDF foi escolhido: o comprovante antigo é de outro registro e não pode ficar vinculado.
    const renamedRecord = !!editing.value && (f.type !== editing.value.type || f.number.trim() !== editing.value.number)
    // Escolher na lista o próprio PDF antigo não vale: ele continua sendo do outro registro.
    const oldPdf = renamedRecord ? editing.value?.document_version_id : undefined
    if (oldPdf && !file && !uploaded.value && (!existingVersion.value || !offeredPdfs.value.some((pdf) => pdf.id === existingVersion.value))) {
      fail('pdf', `O PDF anexado é do registro ${editing.value?.type} ${editing.value?.number}. Anexe o PDF de ${f.type} ${f.number.trim()} ou escolha um PDF já enviado.`)
    }
    if (file && !uploaded.value) {
      let documentId = ''
      // Tipo ou número mudaram: o título nasce deles, então vai para um documento novo e o antigo não é renomeado.
      const renamed = !!editing.value && (f.type !== editing.value.type || f.number.trim() !== editing.value.number)
      if (editing.value?.document_version_id && !renamed) {
        const { data, error } = await supabase.from('document_versions').select('document_id, documents!document_versions_document_fk(archived_at, visible_to_client)')
          .eq('organization_id', props.orgId).eq('project_id', props.projectId).eq('id', editing.value.document_version_id).single()
        if (error) throw error
        if (data.documents && !data.documents.archived_at && !data.documents.visible_to_client) {
          documentId = data.document_id
        }
      }
      const target = documentId ? { documentId } : { title: `${f.type} ${f.number.trim()}`, category: 'technical_responsibility' as const, visible: false }
      uploaded.value = await documentStorage.put({
        ...target, file, orgId: props.orgId, projectId: props.projectId, notes: '', requireInternal: true,
      })
    }
    const fields = {
      ...f, number: f.number.trim(), professional_name: f.professional_name.trim(), uf,
      parent_id: f.parent_id || null, closed_on: f.status === 'active' ? null : f.closed_on || null,
      document_version_id: uploaded.value ?? (existingVersion.value || editing.value?.document_version_id || null),
    }
    const result = editing.value
      ? await supabase.from('technical_responsibilities').update(fields)
        .eq('organization_id', props.orgId).eq('project_id', props.projectId).eq('id', editing.value.id).select('id').single()
      : await supabase.from('technical_responsibilities').insert({ ...fields, id: newId, organization_id: props.orgId, project_id: props.projectId })
    if (result.error && !(!editing.value && result.error.code === '23505')) throw result.error
    if (result.error) {
      // Id já gravado: a tentativa anterior entrou e só a resposta se perdeu. Igual ao que está na tela, confirma; diferente,
      // passa a editar o registro gravado mantendo a tela, e o próximo envio o atualiza.
      await loadRows()
      const saved = rows.value.find((r) => r.id === newId)
      if (!saved) throw result.error
      const same = (r: typeof fields | Responsibility) => JSON.stringify([r.type, r.council, r.number, r.professional_name, r.uf, r.registered_on,
        r.closed_on ?? null, r.status, [...r.activities].sort(), r.parent_id ?? null, r.document_version_id ?? null])
      if (same(saved) !== same(fields)) {
        editing.value = saved
        throw new Error('Este registro já tinha sido gravado antes, com outros dados. Para trocar pelos que estão na tela, salve de novo.')
      }
    }
    showForm.value = false
    // Já gravou: falha ao reler a lista não pode parecer falha do registro (e convidar a repetir).
    try {
      await loadRows()
      notice.value = 'Registro salvo.'
    } catch {
      notice.value = 'Registro salvo. A lista não foi atualizada; recarregue a página antes de repetir.'
    }
  } catch (err) { error.value = errorMessage(err) }
  finally {
    busy.value = false
    if (invalid.value) {
      await nextTick()
      formEl.value?.querySelector<HTMLElement>(`#${fieldIds[invalid.value]}`)?.focus()
    } else await back()
  }
}

async function download(versionId: string) {
  busy.value = true
  error.value = ''
  try {
    const { data, error } = await supabase.from('document_versions').select('attachment_id').eq('organization_id', props.orgId)
      .eq('project_id', props.projectId).eq('id', versionId).single()
    if (error) throw error
    window.location.assign(await documentStorage.getSignedUrl(data.attachment_id))
  } catch (err) { error.value = errorMessage(err) }
  finally { busy.value = false }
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
      title="ART, RRT e TRT"
      :cells="project ? [{ label: 'Obra', value: project }] : []"
    />
    <p>O sistema registra; a emissão e a baixa são feitas no conselho profissional.</p>
    <p>O sistema não confere o número nem a autenticidade junto ao conselho. Essa conferência continua com o responsável técnico.</p>
    <div role="alert">
      <p
        v-if="error"
        id="tr-error"
        class="error"
      >
        {{ error }}
      </p>
    </div>
    <div
      id="tr-notice"
      role="status"
      tabindex="-1"
    >
      <p v-if="loading">
        Carregando registros…
      </p>
      <p v-else-if="notice">
        {{ notice }}
      </p>
    </div>
    <p v-if="!loading && !project && !error">
      Obra indisponível.
    </p>
    <template v-if="project && !loading">
      <p v-if="!rows.length">
        Nenhum registro de responsabilidade técnica.
      </p>
      <ul
        v-else
        class="list list-spaced"
      >
        <li
          v-for="row in rows"
          :key="row.id"
        >
          <div class="row-main">
            <strong>{{ row.type }} {{ row.number }}</strong>
            <span class="row-meta">{{ row.professional_name }} · {{ row.council }}/{{ row.uf }} · {{ registrationDate(row.registered_on) }}</span>
            <span
              v-if="!row.document_version_id"
              class="tag"
            >Sem comprovante anexado</span>
          </div>
          <div class="row-aside">
            <span
              class="tag"
              :class="{ 'tag-ok': row.status === 'active' }"
            >{{ statuses[row.status] }}</span>
            <button
              v-if="row.document_version_id"
              class="button-secondary"
              type="button"
              :disabled="busy"
              :aria-label="`Baixar PDF de ${row.type} ${row.number} ${row.uf}`"
              @click="download(row.document_version_id)"
            >
              Baixar PDF
            </button>
            <button
              v-if="edit"
              class="button-secondary"
              type="button"
              :disabled="busy"
              :aria-label="`Editar registro ${row.type} ${row.number} ${row.uf}`"
              @click="open(row)"
            >
              Editar registro
            </button>
          </div>
        </li>
      </ul>
      <button
        v-if="edit"
        type="button"
        :disabled="busy"
        @click="open()"
      >
        Novo registro
      </button>
      <form
        v-if="edit && showForm"
        ref="formEl"
        @submit.prevent="save"
      >
        <fieldset :disabled="busy">
          <legend>{{ editing ? 'Editar registro' : 'Novo registro' }}</legend>
          <label>Tipo <select
            v-model="form.type"
            @change="form.council = councils[form.type][0]!"
          ><option
            v-for="(_, type) in councils"
            :key="type"
            :value="type"
          >{{ type }}</option></select></label>
          <label>Número <input
            v-model="form.number"
            required
          ></label>
          <label>Profissional <input
            v-model="form.professional_name"
            required
          ></label>
          <label>Conselho profissional <select v-model="form.council"><option
            v-for="council in councils[form.type]"
            :key="council"
            :value="council"
          >{{ council === 'CFT' ? 'CFT (federal)' : council }}</option></select></label>
          <label>UF <select
            id="tr-uf"
            v-model="form.uf"
            required
            v-bind="fieldError('uf')"
          ><option value="">Selecione</option><option
            v-for="uf in federativeUnits"
            :key="uf"
          >{{ uf }}</option></select></label>
          <label>Registro principal (opcional)
            <select v-model="form.parent_id">
              <option value="">Selecione</option>
              <option
                v-for="row in rows.filter((item) => item.id !== editing?.id)"
                :key="row.id"
                :value="row.id"
              >{{ row.type }} {{ row.number }}</option>
            </select>
          </label>
          <fieldset v-bind="fieldError('activities')">
            <legend>Atividades técnicas</legend>
            <p>As atividades selecionadas são editáveis. Valide a seleção com o responsável técnico.</p>
            <label
              v-for="(label, value, index) in activities"
              :key="value"
              class="check"
            ><input
              :id="`tr-activity-${index}`"
              v-model="form.activities"
              :value="value"
              type="checkbox"
            > {{ label }}</label>
          </fieldset>
          <label>Registrada em <input
            v-model="form.registered_on"
            type="date"
            lang="pt-BR"
            required
          ></label>
          <label>Situação <select
            v-model="form.status"
            @change="form.closed_on = ''"
          ><option
            v-for="(label, value) in statuses"
            :key="value"
            :value="value"
          >{{ label }}</option></select></label>
          <label v-if="form.status !== 'active'">{{ statusDates[form.status] }} <input
            id="tr-closed-on"
            v-model="form.closed_on"
            type="date"
            lang="pt-BR"
            v-bind="fieldError('closed_on')"
          ></label>
          <label v-if="offeredPdfs.length && !uploaded">Usar PDF já enviado
            <select
              v-model="existingVersion"
              @change="fileInput && (fileInput.value = '')"
            >
              <option value="">Selecionar arquivo do aparelho</option>
              <option
                v-for="pdf in offeredPdfs"
                :key="pdf.id"
                :value="pdf.id"
              >{{ pdf.label }}</option>
            </select>
          </label>
          <label>PDF (opcional) <input
            id="tr-pdf"
            ref="fileInput"
            v-bind="fieldError('pdf')"
            type="file"
            accept="application/pdf,.pdf"
            :disabled="!!uploaded || !!existingVersion"
          ></label>
          <div role="status">
            <p v-if="uploaded">
              PDF enviado. Salve o registro para vinculá-lo.
            </p>
          </div>
          <button>Salvar registro</button>
          <button
            type="button"
            @click="showForm = false"
          >
            Cancelar
          </button>
        </fieldset>
      </form>
    </template>
  </main>
</template>
