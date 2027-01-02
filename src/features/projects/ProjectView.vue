<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { supabase } from '@/services/supabase'
import SavedProjects from '@/features/offline/SavedProjects.vue'
import { classifyFailure } from '@/features/offline/errors'
import { ReadOnlyError, readOnlyOffline } from '@/features/offline/readOnlyMode'
import { errorMessage } from '@/shared/lib/errors'
import { trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import type { Json, Tables, TablesInsert } from '@/shared/types/database'
import PageStamp from '@/shared/ui/PageStamp.vue'
import { workspaceAccess } from './access'
import { contractModes, projectStatuses, projectTypes } from './labels'
import ProjectAcknowledgments from './ProjectAcknowledgments.vue'
import { rememberFocus } from '@/shared/lib/focus'
import { readAddress, writeAddress } from './address'
import ProjectAlerts from './ProjectAlerts.vue'
import ProjectDocuments from './ProjectDocuments.vue'
import ProjectPeople from './ProjectPeople.vue'
import ConfirmDialog from '@/shared/ui/ConfirmDialog.vue'
import { dateProblem } from './rules'
import { projectSummary } from './summary'

const props = defineProps<{ orgId: string; projectId?: string }>()
const router = useRouter()
const defaults = () => ({
  name: '', code: '', description: '', type: 'residential_new' as Tables<'projects'>['type'],
  contract_mode: 'lump_sum' as Tables<'projects'>['contract_mode'], status: 'planning' as Tables<'projects'>['status'],
  financed: false, financing_agent: '', address: '', neighborhood: '', city: '', state: '', property_registration: '', built_area: null as number | null,
  permit_number: '', permit_expires_on: '', approved_project: false, approved_on: '', cno: '',
  planned_start: '', planned_end: '', actual_start: '', actual_end: '', handover_on: '', warranty_until: '',
})
const form = ref(defaults())
const markSaved = trackUnsavedForm(() => form.value)
const project = shallowRef<Tables<'projects'> | null>(null)
const indicators = ref<Tables<'project_indicators'> | null>(null)
const edit = ref(false)
const staff = ref(false)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const notice = ref('')
// Falha de rede (nunca recusa) antes de a obra chegar: só o nome e os links que abrem com a cópia do aparelho.
const noAnswer = ref(false)
const formReady = computed(() => !!project.value || (!props.projectId && edit.value))
const readOnly = computed(() => !!project.value && !edit.value)
const summary = computed(() => (project.value ? projectSummary(project.value) : []))
const isArchived = computed(() => !!project.value?.archived_at || project.value?.status === 'archived')
const federativeUnits = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')
const dateFields = {
  planned_start: 'Início previsto', planned_end: 'Fim previsto', actual_start: 'Início real',
  actual_end: 'Fim real', handover_on: 'Entrega', warranty_until: 'Garantia até',
} as const
let loadRequest = 0
// Saiu da tela (voltou, trocou de obra): a resposta que chegar depois não leva a pessoa de volta.
onBeforeUnmount(() => { loadRequest++ })

function populate(row: Tables<'projects'>) {
  const address = row.address
  form.value = {
    name: row.name, code: row.code, description: row.description ?? '', type: row.type,
    contract_mode: row.contract_mode, status: row.status, financed: row.financed, financing_agent: row.financing_agent ?? '',
    address: readAddress(address).text, neighborhood: readAddress(address).neighborhood, city: readAddress(address).city,
    state: readAddress(address).state,
    property_registration: row.property_registration ?? '', built_area: row.built_area,
    permit_number: row.permit_number ?? '', permit_expires_on: row.permit_expires_on ?? '',
    approved_project: row.approved_project, approved_on: row.approved_on ?? '', cno: row.cno ?? '',
    planned_start: row.planned_start ?? '', planned_end: row.planned_end ?? '', actual_start: row.actual_start ?? '',
    actual_end: row.actual_end ?? '', handover_on: row.handover_on ?? '', warranty_until: row.warranty_until ?? '',
  }
  markSaved()
}

watch([() => props.orgId, () => props.projectId], async () => {
  const request = ++loadRequest
  project.value = null
  indicators.value = null
  edit.value = false
  staff.value = false
  form.value = defaults()
  markSaved()
  loading.value = true
  error.value = ''
  notice.value = ''
  noAnswer.value = false
  try {
    if (readOnlyOffline.value) throw new ReadOnlyError()
    const access = await workspaceAccess(props.orgId)
    if (request !== loadRequest) return
    edit.value = access.edit
    staff.value = access.staff
    if (!props.projectId) return
    const result = await supabase.from('projects').select('*').eq('organization_id', props.orgId).eq('id', props.projectId).retry(false).maybeSingle()
    if (request !== loadRequest) return
    if (result.error) throw result.error
    if (result.data) {
      project.value = result.data
      populate(result.data)
      await loadIndicators(result.data, request)
    }
  } catch (err) {
    if (request === loadRequest) {
      error.value = errorMessage(err)
      noAnswer.value = !!props.projectId && !project.value && (readOnlyOffline.value || classifyFailure(err) === 'network')
    }
  } finally {
    if (request === loadRequest) loading.value = false
  }
}, { immediate: true })

async function loadIndicators(row: Tables<'projects'>, request = loadRequest) {
  const { data, error } = await supabase.from('project_indicators').select('*')
    .eq('organization_id', row.organization_id).eq('project_id', row.id).maybeSingle()
  if (request !== loadRequest) return
  if (error) throw error
  indicators.value = data
}

// Arquivar trava a escrita de toda a equipe: pede confirmação antes (o diálogo também avisa do que não foi salvo).
const confirmingArchive = ref(false)
function confirmArchive() { confirmingArchive.value = false; void save(true) }

async function save(archive?: boolean) {
  // Salvar a ficha: as datas seguem as regras do banco, ditas com o nome do campo em vez de uma recusa genérica.
  if (archive === undefined) {
    const problem = dateProblem(form.value)
    if (problem) { error.value = problem; return }
  }
  // Os campos travam durante a gravação e o botão que tinha o foco o perde: ele volta no fim.
  const back = rememberFocus()
  saving.value = true
  notice.value = ''
  error.value = ''
  const request = loadRequest
  const orgId = props.orgId
  const projectId = props.projectId
  const restoringLegacyStatus = archive === false && project.value?.status === 'archived'
  try {
    const f = form.value
    // Bairro, cidade e UF vão dentro do endereço (jsonb), não como colunas: ficam fora do que vai para a tabela.
    const { neighborhood, city, state, ...columns } = f
    const address = writeAddress(project.value?.address, f.address, { neighborhood, city, state }) as NonNullable<Json>
    const fields: Omit<TablesInsert<'projects'>, 'organization_id'> = {
      ...columns, name: f.name.trim(), code: f.code.trim(), description: f.description.trim() || null, address,
      financing_agent: f.financed ? f.financing_agent.trim() || null : null,
      property_registration: f.property_registration.trim() || null, built_area: typeof f.built_area === 'number' ? f.built_area : null,
      permit_number: f.permit_number.trim() || null, permit_expires_on: f.permit_expires_on || null,
      approved_on: f.approved_project ? f.approved_on || null : null, cno: f.cno.trim() || null,
      planned_start: f.planned_start || null, planned_end: f.planned_end || null,
      actual_start: f.actual_start || null, actual_end: f.actual_end || null,
      handover_on: f.handover_on || null, warranty_until: f.warranty_until || null,
    }
    let result
    if (projectId && archive === false) {
      const { error } = await supabase.rpc('restore_c01_project', { p_org: orgId, p_project: projectId })
      if (error) throw error
      result = await supabase.from('projects').select('*').eq('organization_id', orgId).eq('id', projectId).single()
    } else if (projectId && archive) {
      result = await supabase.from('projects').update({ archived_at: new Date().toISOString() })
        .eq('organization_id', orgId).eq('id', projectId).select('*').single()
    } else if (projectId) {
      // O formulário vai inteiro: só grava se a obra ainda é a que está na tela, para não desfazer outra gravação.
      const saved = await supabase.from('projects').update(fields).eq('organization_id', orgId).eq('id', projectId)
        .eq('updated_at', project.value!.updated_at).select('*').maybeSingle()
      if (!saved.error && !saved.data) {
        throw new Error('A obra não foi salva: ela pode ter mudado depois que você abriu esta tela, ou o seu acesso mudou. '
          + 'Anote o que digitou, porque recarregar descarta o que não foi salvo. Depois recarregue a página e salve de novo.')
      }
      result = { error: saved.error, data: saved.data! }
    } else {
      result = await supabase.from('projects').insert({ ...fields, organization_id: orgId }).select('*').single()
    }
    const { data, error } = result
    if (request !== loadRequest) return
    if (error) throw error
    if (!projectId) {
      markSaved()
      await router.replace(`/org/${orgId}/obras/${data.id}`)
      return
    }
    project.value = data
    populate(data)
    if (archive === true) notice.value = 'Obra arquivada.'
    else if (archive === false) notice.value = restoringLegacyStatus ? 'Obra reativada em planejamento.' : 'Obra reativada.'
    else notice.value = 'Obra salva.'
    await loadIndicators(data)
  } catch (err) {
    if (request === loadRequest) error.value = errorMessage(err)
  } finally {
    saving.value = false
    await back()
  }
}
</script>

<template>
  <nav
    class="crumbs"
    aria-label="Localização"
  >
    <RouterLink :to="`/org/${orgId}`">Painel</RouterLink>
  </nav>
  <main class="page page-after-crumbs">
    <PageStamp
      :title="project?.name ?? (projectId ? 'Obra' : 'Nova obra')"
      :cells="project ? [{ label: 'Código', value: project.code }, { label: 'Situação', value: project.archived_at ? 'Arquivada' : projectStatuses[project.status] }] : []"
    />
    <div role="status">
      <p v-if="loading">
        Carregando obra…
      </p>
    </div>
    <div role="alert">
      <p
        v-if="error"
        class="error"
      >
        {{ error }}
      </p>
    </div>
    <SavedProjects
      v-if="noAnswer"
      :org-id="orgId"
      :project-id="projectId"
    />
    <div role="status">
      <p v-if="notice">
        {{ notice }}
      </p>
    </div>
    <p v-if="!loading && !formReady && !error">
      Obra indisponível.
    </p>

    <template v-if="formReady && !loading">
      <ProjectAlerts :indicators="indicators" />
      <div
        v-if="project"
        class="actions"
      >
        <RouterLink
          v-if="staff"
          class="button"
          :to="`/org/${orgId}/obras/${project.id}/eap`"
        >EAP e progresso</RouterLink>
        <RouterLink
          v-if="staff"
          class="button button-secondary"
          :to="`/org/${orgId}/obras/${project.id}/rdo`"
        >Diário de obra (RDO)</RouterLink>
        <RouterLink
          v-if="edit"
          class="button button-secondary"
          :to="`/org/${orgId}/obras/${project.id}/relatorios`"
        >Relatórios PDF</RouterLink>
        <RouterLink
          v-if="staff"
          class="button button-secondary"
          :to="`/org/${orgId}/obras/${project.id}/qualidade`"
        >Qualidade (FVS e NC)</RouterLink>
        <RouterLink
          v-if="edit"
          class="button button-secondary"
          :to="`/org/${orgId}/obras/${project.id}/avisos`"
        >Avisos ao cliente</RouterLink>
        <RouterLink
          class="button button-secondary"
          :to="`/org/${orgId}/obras/${project.id}/responsabilidade-tecnica`"
        >ART, RRT e TRT</RouterLink>
        <RouterLink
          v-if="edit"
          class="button button-secondary"
          :to="`/org/${orgId}/obras/${project.id}/auditoria`"
        >Histórico interno</RouterLink>
      </div>
      <section
        v-if="readOnly"
        aria-labelledby="dados-obra-titulo"
      >
        <h2
          id="dados-obra-titulo"
          class="sr-only"
        >
          Dados da obra
        </h2>
        <dl class="project-summary">
          <div
            v-for="row in summary"
            :key="row.label"
          >
            <dt>{{ row.label }}</dt>
            <dd>{{ row.value }}</dd>
          </div>
        </dl>
      </section>
      <form
        v-else
        @submit.prevent="save()"
      >
        <fieldset :disabled="!edit || saving || isArchived">
          <legend>Identificação</legend>
          <label>Nome <span
            class="required"
            aria-hidden="true"
          >*</span><span class="sr-only"> (obrigatório)</span> <input
            v-model="form.name"
            required
            maxlength="200"
          ></label>
          <label>Código <span
            class="required"
            aria-hidden="true"
          >*</span><span class="sr-only"> (obrigatório)</span> <input
            v-model="form.code"
            required
            maxlength="60"
          ></label>
          <label>Descrição <textarea
            v-model="form.description"
            maxlength="5000"
          /></label>
        </fieldset>
        <fieldset :disabled="!edit || saving || isArchived">
          <legend>Classificação</legend>
          <label>Tipo <select v-model="form.type"><option
            v-for="(label, value) in projectTypes"
            :key="value"
            :value="value"
          >{{ label }}</option></select></label>
          <label>Modalidade contratual <select v-model="form.contract_mode"><option
            v-for="(label, value) in contractModes"
            :key="value"
            :value="value"
          >{{ label }}</option></select></label>
          <label>Situação <select v-model="form.status"><option
            v-for="(label, value) in projectStatuses"
            :key="value"
            :value="value"
            :disabled="value === 'archived'"
          >{{ label }}</option></select></label>
          <label class="check"><input
            v-model="form.financed"
            type="checkbox"
          > Obra financiada</label>
          <label v-if="form.financed">Agente financeiro <input
            v-model="form.financing_agent"
            maxlength="120"
          ></label>
        </fieldset>
        <fieldset :disabled="!edit || saving || isArchived">
          <legend>Imóvel e legal</legend>
          <label>Endereço (só a equipe vê) <input
            v-model="form.address"
            maxlength="300"
          ></label>
          <label>Bairro (o cliente vê no portal) <input
            v-model="form.neighborhood"
            maxlength="80"
            autocomplete="off"
          ></label>
          <label>Cidade (o cliente vê no portal) <input
            v-model="form.city"
            maxlength="80"
            autocomplete="off"
          ></label>
          <label>UF (o cliente vê no portal) <select v-model="form.state"><option value="">Não informar</option><option
            v-for="uf in federativeUnits"
            :key="uf"
            :value="uf"
          >{{ uf }}</option></select></label>
          <label>Matrícula do imóvel <input
            v-model="form.property_registration"
            maxlength="60"
          ></label>
          <label>Área construída (m²) <input
            v-model.number="form.built_area"
            type="number"
            min="0"
            step="any"
          ></label>
          <label>Alvará <input
            v-model="form.permit_number"
            maxlength="60"
          ></label>
          <label>Validade do alvará <input
            v-model="form.permit_expires_on"
            type="date"
            lang="pt-BR"
          ></label>
          <label class="check"><input
            v-model="form.approved_project"
            type="checkbox"
          > Projeto aprovado</label>
          <label v-if="form.approved_project">Data da aprovação <input
            v-model="form.approved_on"
            type="date"
            lang="pt-BR"
          ></label>
          <label>CNO <input
            v-model="form.cno"
            maxlength="40"
          ></label>
        </fieldset>
        <fieldset :disabled="!edit || saving || isArchived">
          <legend>Datas</legend>
          <label
            v-for="(label, field) in dateFields"
            :key="field"
          >{{ label }} <input
            v-model="form[field]"
            type="date"
            lang="pt-BR"
          ></label>
        </fieldset>
        <div
          v-if="edit"
          class="actions"
        >
          <p v-if="project?.status === 'archived'">
            Esta obra será reativada em planejamento.
          </p>
          <button
            v-if="!isArchived"
            :disabled="saving"
          >
            Salvar obra
          </button>
          <button
            v-if="project"
            class="button-secondary"
            type="button"
            :disabled="saving"
            @click="isArchived ? save(false) : (confirmingArchive = true)"
          >
            {{ isArchived ? 'Reativar obra' : 'Arquivar obra' }}
          </button>
        </div>
      </form>

      <ConfirmDialog
        :open="confirmingArchive"
        title="Arquivar esta obra?"
        confirm-label="Arquivar obra"
        cancel-label="Cancelar"
        @confirm="confirmArchive"
        @cancel="confirmingArchive = false"
      >
        <p>A equipe deixa de poder lançar progresso, RDO e fotos nela, e ela sai da lista de obras. Dá para reativar depois.</p>
        <p v-if="markSaved.dirty()">
          O que foi digitado na ficha e não foi salvo será descartado.
        </p>
      </ConfirmDialog>
      <template v-if="project">
        <ProjectPeople
          :key="project.id"
          :org-id="orgId"
          :project-id="project.id"
          :can-edit="edit"
          :archived="isArchived"
        />
        <ProjectAcknowledgments
          v-if="edit"
          :key="`trilha:${orgId}:${project.id}`"
          :org-id="orgId"
          :project-id="project.id"
        />
        <ProjectDocuments
          :key="project.id"
          :org-id="orgId"
          :project-id="project.id"
          :can-edit="edit && !isArchived"
        />
      </template>
    </template>
  </main>
</template>

<style scoped>
.project-summary { margin: 1.5rem 0 0; max-width: 32rem; }
.project-summary > div { padding: 0.5rem 0; border-bottom: 1px solid var(--linha); }
.project-summary dt { color: var(--texto-2); font-size: 0.9375rem; }
.project-summary dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
.required { color: var(--erro); font-weight: 700; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
