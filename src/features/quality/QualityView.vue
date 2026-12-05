<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { supabase } from '@/services/supabase'
import { errorMessage } from '@/shared/lib/errors'
import { formatDate, formatDateTime } from '@/shared/lib/format'
import { uuidv7 } from '@/shared/lib/uuid'
import PageStamp from '@/shared/ui/PageStamp.vue'
import {
  changeNcStatus, changeQualityStatus, concludeInspection, createNonconformity, discardInspection, inspectionStatus, listInspections,
  listNonconformities, listResponsibles, listServices, listTemplates, qualityAccess, saveAnswers, startInspection,
  updateNonconformity, versionsOf,
  type AnswerRow, type InspectionRow, type NcInput, type NcRow, type ServiceRow, type TemplateWithVersions,
} from './api'
import {
  answerLabels, conclusionProblem, inspectionLabels, ncLabels, ncSteps, originLabels, qualityLabels, severityLabels,
  type AnswerDraft, type NcSeverity, type NcStep,
} from './rules'

const props = defineProps<{ orgId: string; projectId: string }>()
type Inspection = InspectionRow & { answers: AnswerRow[] }

const project = ref<string | null>(null)
const open = ref(false)
const access = ref({ userId: null as string | null, manager: false, field: false, canValidate: false })
const services = ref<ServiceRow[]>([])
const inspections = ref<Inspection[]>([])
const ncs = ref<NcRow[]>([])
const templates = ref<TemplateWithVersions[]>([])
const people = ref<{ id: string; name: string }[]>([])
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')

const chosenTemplate = ref<Record<string, string>>({})
const activeId = ref<string | null>(null)
const answers = ref<Record<string, AnswerDraft>>({})
const notes = ref('')
const reason = ref('')
const severity = ref<NcSeverity>('medium')
const qualityReason = ref<Record<string, string>>({})
const ncReason = ref<Record<string, string>>({})
const ncAction = ref<Record<string, string>>({})

const emptyNc = (): NcInput => ({
  title: '', description: '', severity: 'medium', origin: 'inspection_visit', nodeId: '', responsibleId: '', dueOn: '',
  visibleToClient: false,
})
const ncForm = ref<NcInput>(emptyNc())
const ncRequestId = ref(uuidv7())
const showNcForm = ref(false)

const published = computed(() => templates.value.filter((t) => !t.archived_at && versionsOf(t).published))
const nodeName = (id: string | null) => services.value.find((s) => s.id === id)?.name ?? '—'
const personName = (id: string | null) => (id ? people.value.find((p) => p.id === id)?.name ?? 'Equipe' : 'Sem responsável')
const inspected = computed(() => services.value.filter((s) => s.requires_inspection))
const draftOf = (nodeId: string) => inspections.value.find((i) => i.wbs_node_id === nodeId && i.status === 'draft')
const history = computed(() => inspections.value.filter((i) => i.status !== 'draft'))
const active = computed(() => inspections.value.find((i) => i.id === activeId.value) ?? null)
const activeItems = computed(() => {
  const ins = active.value
  if (!ins) return []
  for (const t of templates.value) {
    const v = t.versions.find((x) => x.id === ins.template_version_id)
    if (v) return v.items
  }
  return []
})
const activeTemplateLabel = computed(() => {
  const ins = active.value
  const t = templates.value.find((x) => x.versions.some((v) => v.id === ins?.template_version_id))
  const v = t?.versions.find((x) => x.id === ins?.template_version_id)
  return t && v ? `${t.name} · versão ${v.version}` : ''
})

// Cada troca de obra invalida as cargas anteriores: resposta atrasada de outra obra não entra na tela.
let generation = 0

async function load(gen = generation) {
  const [s, i, n, t] = await Promise.all([
    listServices(props.orgId, props.projectId), listInspections(props.orgId, props.projectId),
    listNonconformities(props.orgId, props.projectId), listTemplates(props.orgId),
  ])
  if (gen !== generation) return
  services.value = s
  inspections.value = i
  ncs.value = n
  templates.value = t
}

watch([() => props.orgId, () => props.projectId], async () => {
  const gen = ++generation
  project.value = null
  activeId.value = null
  services.value = []
  inspections.value = []
  ncs.value = []
  error.value = ''
  loading.value = true
  try {
    const { data, error: e } = await supabase.from('projects').select('name, status, archived_at')
      .eq('organization_id', props.orgId).eq('id', props.projectId).maybeSingle()
    if (e) throw e
    const who = await qualityAccess(props.orgId, props.projectId)
    const team = data ? await listResponsibles(props.orgId, props.projectId) : []
    if (data) await load(gen)
    if (gen !== generation) return
    project.value = data?.name ?? null
    open.value = !!data && !data.archived_at && !['archived', 'cancelled'].includes(data.status)
    access.value = who
    people.value = team
  } catch (err) { if (gen === generation) error.value = errorMessage(err) }
  finally { if (gen === generation) loading.value = false }
}, { immediate: true })

async function run(action: () => Promise<unknown>, done: string) {
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await action()
  } catch (err) {
    error.value = errorMessage(err)
    busy.value = false
    return false
  }
  // A ação já gravou: falha ao recarregar a lista não pode parecer falha da ação (e convidar a repetir).
  try {
    await load()
    notice.value = done
  } catch {
    notice.value = `${done} A lista não foi atualizada; recarregue a página.`
  } finally { busy.value = false }
  return true
}

function openInspection(ins: Inspection) {
  activeId.value = ins.id
  answers.value = Object.fromEntries(ins.answers.map((a) => [a.item_id, { answer: a.answer, justification: a.justification ?? '' }]))
  notes.value = ins.notes ?? ''
  reason.value = ''
  severity.value = 'medium'
}

async function start(node: ServiceRow) {
  const templateId = chosenTemplate.value[node.id]
  if (!templateId) { error.value = 'Escolha o modelo de FVS.'; return }
  let id = ''
  if (await run(async () => { id = await startInspection(node.id, templateId) }, 'FVS iniciada.')) {
    const ins = inspections.value.find((i) => i.id === id)
    if (ins) openInspection(ins)
  }
}

function answerOf(itemId: string): AnswerDraft {
  answers.value[itemId] ??= { answer: '', justification: '' }
  return answers.value[itemId]
}

async function save() {
  const ins = active.value
  if (ins) await run(() => saveAnswers(ins.id, answers.value, notes.value), 'Respostas salvas.')
}

async function conclude(result: 'approved' | 'rejected') {
  const ins = active.value
  if (!ins) return
  const problem = conclusionProblem(activeItems.value, answers.value, result, reason.value)
  if (problem) { error.value = problem; return }
  const ok = await run(async () => {
    try {
      await saveAnswers(ins.id, answers.value, notes.value)
    } catch (err) {
      // Tentativa anterior já concluiu (a resposta se perdeu): a conclusão repetida devolve o mesmo hash.
      if (await inspectionStatus(ins.id) !== result) throw err
    }
    await concludeInspection(ins.id, result, reason.value, severity.value)
  }, result === 'approved' ? 'FVS aprovada e registrada.' : 'FVS reprovada. A NC foi aberta.')
  if (ok) activeId.value = null
}

async function discard() {
  const ins = active.value
  if (!ins) return
  if (!reason.value.trim()) { error.value = 'Escreva o motivo do descarte.'; return }
  if (await run(() => discardInspection(ins.id, reason.value), 'FVS descartada. Ela continua no histórico.')) activeId.value = null
}

async function moveQuality(node: ServiceRow, to: 'in_correction' | 'awaiting_reinspection') {
  await run(() => changeQualityStatus(node.id, to, qualityReason.value[node.id] ?? ''), `Serviço: ${qualityLabels[to]}.`)
}

async function stepNc(nc: NcRow, step: NcStep) {
  const why = ncReason.value[nc.id] ?? ''
  if (step.needsReason && !why.trim()) { error.value = 'Escreva o motivo desta mudança.'; return }
  if (await run(() => changeNcStatus(nc.id, step.to, why), `NC: ${ncLabels[step.to]}.`)) ncReason.value[nc.id] = ''
}

async function saveAction(nc: NcRow) {
  await run(() => updateNonconformity(nc, { corrective_action: ncAction.value[nc.id] ?? nc.corrective_action }), 'Ação corretiva salva.')
}

async function createNc() {
  if (!ncForm.value.title.trim()) { error.value = 'Informe o título da NC.'; return }
  if (await run(() => createNonconformity(props.projectId, ncForm.value, ncRequestId.value), 'NC registrada.')) {
    ncForm.value = emptyNc()
    ncRequestId.value = uuidv7()
    showNcForm.value = false
  }
}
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
      title="Qualidade: FVS e não conformidades"
      :cells="project ? [{ label: 'Obra', value: project }] : []"
    />
    <p>
      O sistema registra a ficha de verificação, o resultado, quem concluiu e quando, com hash de integridade.
      A aprovação técnica do serviço continua com o profissional habilitado.
    </p>
    <p
      v-if="error"
      class="error"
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
    <p
      v-if="loading"
      role="status"
    >
      Carregando qualidade…
    </p>
    <p v-else-if="!project && !error">
      Obra indisponível.
    </p>

    <template v-if="project && !loading">
      <p v-if="access.manager">
        <RouterLink :to="`/org/${orgId}/modelos-fvs`">Modelos de FVS da empresa</RouterLink>
      </p>

      <section aria-labelledby="fvs-title">
        <h2 id="fvs-title">
          Serviços com inspeção
        </h2>
        <p v-if="!inspected.length">
          Nenhum serviço da EAP exige inspeção. Marque "exige inspeção" no serviço, na tela da EAP.
        </p>
        <ul
          v-else
          class="list list-spaced"
        >
          <li
            v-for="s in inspected"
            :key="s.id"
          >
            <div class="row-main">
              <strong>{{ s.name }}</strong>
              <span class="row-meta">{{ s.op_status === 'finished' ? 'Execução finalizada' : 'Execução em aberto' }}</span>
            </div>
            <div class="row-aside">
              <span
                class="tag"
                :class="{ 'tag-ok': s.quality_status === 'approved' }"
              >{{ s.quality_status ? qualityLabels[s.quality_status] : '—' }}</span>
              <template
                v-if="open && access.canValidate && s.op_status === 'finished'
                  && ['awaiting_inspection', 'awaiting_reinspection'].includes(s.quality_status ?? '')"
              >
                <button
                  v-if="draftOf(s.id) && draftOf(s.id)!.created_by === access.userId"
                  type="button"
                  :disabled="busy"
                  @click="openInspection(draftOf(s.id)!)"
                >
                  Continuar FVS
                </button>
                <span
                  v-else-if="draftOf(s.id)"
                  class="tag"
                >FVS em preenchimento por outra pessoa</span>
                <template v-else>
                  <label>Modelo
                    <select v-model="chosenTemplate[s.id]">
                      <option value="">Selecione</option>
                      <option
                        v-for="t in published"
                        :key="t.id"
                        :value="t.id"
                      >{{ t.name }} (versão {{ versionsOf(t).published?.version }})</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    :disabled="busy || !published.length"
                    @click="start(s)"
                  >
                    Iniciar FVS
                  </button>
                </template>
              </template>
              <button
                v-if="open && access.manager && draftOf(s.id) && draftOf(s.id)!.created_by !== access.userId"
                class="button-secondary"
                type="button"
                :disabled="busy"
                @click="openInspection(draftOf(s.id)!)"
              >
                Ver FVS em andamento
              </button>
              <template v-if="open && (access.manager || access.field) && ['rejected', 'in_correction'].includes(s.quality_status ?? '')">
                <label>Observação (opcional) <input v-model="qualityReason[s.id]"></label>
                <button
                  v-if="s.quality_status === 'rejected'"
                  class="button-secondary"
                  type="button"
                  :disabled="busy"
                  @click="moveQuality(s, 'in_correction')"
                >
                  Iniciar correção
                </button>
                <button
                  v-else
                  class="button-secondary"
                  type="button"
                  :disabled="busy"
                  @click="moveQuality(s, 'awaiting_reinspection')"
                >
                  Pedir reinspeção
                </button>
              </template>
            </div>
          </li>
        </ul>
        <p v-if="access.manager && !access.canValidate">
          Seu cadastro não tem a permissão "pode validar". Peça ao administrador para conceder, se você é o responsável técnico.
        </p>
      </section>

      <form
        v-if="active"
        aria-labelledby="ficha-title"
        @submit.prevent="save"
      >
        <fieldset :disabled="busy || active.created_by !== access.userId">
          <legend id="ficha-title">
            FVS: {{ nodeName(active.wbs_node_id) }} · tentativa {{ active.attempt }}
          </legend>
          <p>{{ activeTemplateLabel }}. Checklist editável pela empresa: ponto de partida, validar com o RT.</p>
          <fieldset
            v-for="item in activeItems"
            :key="item.id"
          >
            <legend>{{ item.position }}. {{ item.text }}{{ item.required ? '' : ' (opcional)' }}</legend>
            <label
              v-for="(label, value) in answerLabels"
              :key="value"
            ><input
              v-model="answerOf(item.id).answer"
              type="radio"
              :name="`item-${item.id}`"
              :value="value"
            > {{ label }}</label>
            <label v-if="answerOf(item.id).answer && answerOf(item.id).answer !== 'conforming'">
              {{ answerOf(item.id).answer === 'non_conforming' ? 'Descreva o problema' : 'Por que não se aplica' }}
              <input
                v-model="answerOf(item.id).justification"
                required
              >
            </label>
          </fieldset>
          <label>Observações <textarea
            v-model="notes"
            rows="2"
          /></label>
          <button>Salvar respostas</button>
          <label>Motivo (obrigatório para reprovar ou descartar) <input v-model="reason"></label>
          <label>Gravidade da NC, se reprovar
            <select v-model="severity">
              <option
                v-for="(label, value) in severityLabels"
                :key="value"
                :value="value"
              >{{ label }}</option>
            </select>
          </label>
          <p>
            Ao concluir, você registra o resultado com assinatura eletrônica simples (Lei 14.063/2020), com data, hora
            e hash. Não é assinatura qualificada, laudo nem substitui ART, RRT ou TRT.
          </p>
          <button
            type="button"
            @click="conclude('approved')"
          >
            Aprovar FVS
          </button>
          <button
            type="button"
            @click="conclude('rejected')"
          >
            Reprovar FVS
          </button>
        </fieldset>
        <button
          v-if="active.created_by === access.userId || access.manager"
          class="button-secondary"
          type="button"
          :disabled="busy"
          @click="discard"
        >
          Descartar FVS
        </button>
        <button
          class="button-secondary"
          type="button"
          @click="activeId = null"
        >
          Fechar ficha
        </button>
      </form>

      <section aria-labelledby="hist-title">
        <h2 id="hist-title">
          Histórico de FVS
        </h2>
        <p v-if="!history.length">
          Nenhuma FVS concluída.
        </p>
        <ul
          v-else
          class="list"
        >
          <li
            v-for="i in history"
            :key="i.id"
          >
            <div class="row-main">
              <strong>{{ nodeName(i.wbs_node_id) }} · tentativa {{ i.attempt }}</strong>
              <span class="row-meta">{{ formatDateTime(i.result_at) }}{{ i.reason ? ` · ${i.reason}` : '' }}</span>
              <span
                v-if="i.content_hash"
                class="row-meta"
              >Hash {{ i.content_hash.slice(0, 12) }}…</span>
            </div>
            <div class="row-aside">
              <span
                class="tag"
                :class="{ 'tag-ok': i.status === 'approved' }"
              >{{ inspectionLabels[i.status] }}</span>
            </div>
          </li>
        </ul>
      </section>

      <section aria-labelledby="nc-title">
        <h2 id="nc-title">
          Não conformidades
        </h2>
        <p v-if="!ncs.length">
          Nenhuma NC registrada.
        </p>
        <ul
          v-else
          class="list list-spaced"
        >
          <li
            v-for="nc in ncs"
            :key="nc.id"
          >
            <div class="row-main">
              <strong>{{ nc.title }}</strong>
              <span class="row-meta">
                {{ originLabels[nc.origin] }} · gravidade {{ severityLabels[nc.severity].toLowerCase() }} ·
                {{ nodeName(nc.wbs_node_id) }} · {{ personName(nc.responsible_id) }}{{ nc.due_on ? ` · prazo ${formatDate(`${nc.due_on}T12:00:00Z`)}` : '' }}
              </span>
              <span
                v-if="nc.description"
                class="row-meta"
              >{{ nc.description }}</span>
              <span
                v-if="['high', 'critical'].includes(nc.severity) && !nc.visible_to_client"
                class="tag"
              >Gravidade alta e oculta do cliente: avalie informar</span>
              <label v-if="open && access.manager && !['closed', 'cancelled'].includes(nc.status)">Ação corretiva
                <input
                  :value="ncAction[nc.id] ?? nc.corrective_action ?? ''"
                  @input="ncAction[nc.id] = ($event.target as HTMLInputElement).value"
                >
                <button
                  class="button-secondary"
                  type="button"
                  :disabled="busy"
                  @click="saveAction(nc)"
                >Salvar ação</button>
              </label>
              <span
                v-else-if="nc.corrective_action"
                class="row-meta"
              >Ação corretiva: {{ nc.corrective_action }}</span>
            </div>
            <div class="row-aside">
              <span
                class="tag"
                :class="{ 'tag-ok': ['resolved', 'closed'].includes(nc.status) }"
              >{{ ncLabels[nc.status] }}</span>
              <template v-if="open && ncSteps(nc.status, access).length">
                <label>Motivo <input v-model="ncReason[nc.id]"></label>
                <button
                  v-for="step in ncSteps(nc.status, access)"
                  :key="step.to"
                  class="button-secondary"
                  type="button"
                  :disabled="busy"
                  @click="stepNc(nc, step)"
                >
                  {{ step.label }}
                </button>
              </template>
            </div>
          </li>
        </ul>
        <button
          v-if="open && access.manager"
          type="button"
          :disabled="busy"
          @click="showNcForm = !showNcForm"
        >
          Registrar NC
        </button>
        <form
          v-if="open && access.manager && showNcForm"
          @submit.prevent="createNc"
        >
          <fieldset :disabled="busy">
            <legend>Nova não conformidade</legend>
            <label>Título <input
              v-model="ncForm.title"
              required
            ></label>
            <label>Descrição <textarea
              v-model="ncForm.description"
              rows="2"
            /></label>
            <p>Descreva o problema técnico. Evite nomes e dados pessoais de trabalhadores.</p>
            <label>Serviço (opcional)
              <select v-model="ncForm.nodeId">
                <option value="">Obra em geral</option>
                <option
                  v-for="s in services"
                  :key="s.id"
                  :value="s.id"
                >{{ s.name }}</option>
              </select>
            </label>
            <label>Origem
              <select v-model="ncForm.origin">
                <option value="inspection_visit">{{ originLabels.inspection_visit }}</option>
                <option value="client">{{ originLabels.client }}</option>
                <option value="other">{{ originLabels.other }}</option>
              </select>
            </label>
            <label>Gravidade
              <select v-model="ncForm.severity">
                <option
                  v-for="(label, value) in severityLabels"
                  :key="value"
                  :value="value"
                >{{ label }}</option>
              </select>
            </label>
            <label>Responsável
              <select v-model="ncForm.responsibleId">
                <option value="">Sem responsável</option>
                <option
                  v-for="p in people"
                  :key="p.id"
                  :value="p.id"
                >{{ p.name }}</option>
              </select>
            </label>
            <label>Prazo <input
              v-model="ncForm.dueOn"
              type="date"
              lang="pt-BR"
            ></label>
            <label><input
              v-model="ncForm.visibleToClient"
              type="checkbox"
            > Visível ao cliente</label>
            <button>Registrar</button>
          </fieldset>
        </form>
      </section>
    </template>
  </main>
</template>
