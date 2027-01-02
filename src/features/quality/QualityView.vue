<script setup lang="ts">
import { readOnlyOffline } from '@/features/offline/readOnlyMode'
import { computed, nextTick, ref, watch } from 'vue'
import { rememberFocus } from '@/shared/lib/focus'
import { supabase } from '@/services/supabase'
import { errorMessage } from '@/shared/lib/errors'
import { LEAVE_MESSAGE, trackUnsavedEdits, trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import { formatDate, formatDateTime } from '@/shared/lib/format'
import { uuidv7 } from '@/shared/lib/uuid'
import PageStamp from '@/shared/ui/PageStamp.vue'
import type { CaptureStatus } from '@/features/photos/useCapture'
import EvidencePhotos from './EvidencePhotos.vue'
import {
  addInspectionPhoto, addNcPhoto, changeNcStatus, changeQualityStatus, concludeInspection, createNonconformity, discardInspection, getInspectionDetail,
  inspectionStatus, listInspections, listNonconformities, listResponsibles, listServices, listTemplates, qualityAccess,
  listInspectionPhotos, listNcPhotos, removeInspectionPhoto, saveAnswers, startInspection, updateNonconformity, versionsOf, NcConflict, type NcPatch,
  type AnswerRow, type InspectionDetail, type InspectionRow, type NcInput, type NcRow, type ServiceRow,
  type TemplateWithVersions,
} from './api'
import {
  LGPD_FIELD_HINT, answerLabels, blockingFvsNcs, blockingNcMessage, conclusionProblem, hasApprovedInspectionAfterNc,
  inspectionConfirmMessage, inspectionLabels, linkedFvsNcs, ncLabels, ncSteps, originLabels, photoProblem, qualityLabels,
  severityLabels, answersPayload,
  type AnswerDraft, type EvidenceLink, type FrozenInspectionAnswer, type NcSeverity, type NcStep,
} from './rules'

const props = defineProps<{ orgId: string; projectId: string }>()
type Inspection = InspectionRow & { answers: AnswerRow[] }
type NcEditDraft = {
  title: string
  description: string
  severity: NcSeverity
  probable_cause: string
  corrective_action: string
  responsible_id: string
  due_on: string
  visible_to_client: boolean
}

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
// O histórico guarda o motivo com até 1000 caracteres, e change_nonconformity_status acrescenta à NC de FVS resolvida uma linha
// fixa ("Resolução manual autorizada pela reinspeção aprovada (inspeção <id>)", 101 caracteres): sobram 899 para o que se digita.
const NC_FVS_REASON_MAX = 899
const ncAction = ref<Record<string, string>>({})
// O que a pessoa abriu antes de mexer: só a diferença para isto é gravada.
const actionBase: Record<string, string | null> = {}
let editBase: NcRow | null = null
const editingNcId = ref<string | null>(null)
const ncEdit = ref<NcEditDraft>({
  title: '', description: '', severity: 'medium', probable_cause: '', corrective_action: '',
  responsible_id: '', due_on: '', visible_to_client: false,
})
const detail = ref<InspectionDetail | null>(null)
// A ficha some com o botão que tinha o foco: depois de concluir ou descartar, o foco vai para o histórico, onde o resultado aparece.
const histTitle = ref<HTMLElement>()
async function focusHistory() {
  await nextTick()
  const now = document.activeElement
  if (!now || now === document.body) histTitle.value?.focus()
}
// Ao abrir a ficha ou a consulta, o foco vai ao título dela; ao fechar, volta ao botão que abriu (ou, se ele não existe mais,
// ao título do histórico).
const sheetTitle = ref<HTMLElement>()
const detailTitle = ref<HTMLElement>()
let backFromSheet: (() => Promise<void>) | null = null
let backFromDetail: (() => Promise<void>) | null = null
const rememberOpener = () => rememberFocus(() => histTitle.value)
async function leaveSheet() {
  activeId.value = null
  const back = backFromSheet ?? focusHistory
  backFromSheet = null
  await back()
}
async function closeDetail() {
  detail.value = null
  const back = backFromDetail ?? focusHistory
  backFromDetail = null
  await back()
}
const inspectionPhotos = ref<EvidenceLink[]>([])
// Lista de fotos não carregou: a tela não cobra foto (o banco confere na conclusão).
const photosUnknown = ref(false)
const ncPhotos = ref<{ nonconformity_id: string; attachment_id: string }[]>([])
const loadingDetail = ref(false)

const emptyNc = (): NcInput => ({
  title: '', description: '', severity: 'medium', origin: 'inspection_visit', nodeId: '', responsibleId: '', dueOn: '',
  visibleToClient: false,
})
const ncForm = ref<NcInput>(emptyNc())
const ncRequestId = ref(uuidv7())
const showNcForm = ref(false)

// answerOf() cria respostas vazias ao desenhar a ficha: só as preenchidas contam.
const markAnswersSaved = trackUnsavedForm(
  () => [notes.value, Object.entries(answers.value).filter(([, a]) => a.answer || a.justification)], () => !!activeId.value)
const ncEditable = (nc: NcRow) => !['closed', 'cancelled'].includes(nc.status)
const markNcEditSaved = trackUnsavedForm(() => ncEdit.value,
  () => ncs.value.some((nc) => nc.id === editingNcId.value && ncEditable(nc)))
const markNcFormSaved = trackUnsavedForm(() => ncForm.value)
trackUnsavedEdits(() => (!!activeId.value && !!reason.value.trim())
  // Só campos que ainda estão na tela: outra pessoa pode ter mudado o serviço ou encerrado a NC depois da digitação.
  || services.value.some((s) => ['rejected', 'in_correction'].includes(s.quality_status ?? '') && !!qualityReason.value[s.id]?.trim())
  || ncs.value.some((nc) => (!!ncReason.value[nc.id]?.trim() && stepsForNc(nc).length > 0)
    || (ncEditable(nc) && (ncAction.value[nc.id] ?? nc.corrective_action ?? '') !== (nc.corrective_action ?? ''))))

const published = computed(() => templates.value.filter((t) => !t.archived_at && versionsOf(t).published))
const nodeName = (id: string | null) => services.value.find((s) => s.id === id)?.name ?? '—'
const personName = (id: string | null) => (id ? people.value.find((p) => p.id === id)?.name ?? 'Equipe' : 'Sem responsável')
const inspected = computed(() => services.value.filter((s) => s.requires_inspection))
const draftOf = (nodeId: string) => inspections.value.find((i) => i.wbs_node_id === nodeId && i.status === 'draft')
const history = computed(() => inspections.value.filter((i) => i.status !== 'draft'))
const active = computed(() => inspections.value.find((i) => i.id === activeId.value) ?? null)
function itemsOf(versionId: string) {
  for (const t of templates.value) {
    const v = t.versions.find((x) => x.id === versionId)
    if (v) return v.items
  }
  return []
}
function templateLabelOf(versionId: string) {
  const t = templates.value.find((x) => x.versions.some((v) => v.id === versionId))
  const v = t?.versions.find((x) => x.id === versionId)
  return t && v ? `${t.name} · versão ${v.version}` : ''
}
const activeItems = computed(() => (active.value ? itemsOf(active.value.template_version_id) : []))
const activeHidden = computed(() => !!services.value.find((s) => s.id === active.value?.wbs_node_id)?.is_hidden_work)
const photosOf = (itemId: string | null) =>
  inspectionPhotos.value.filter((p) => p.item_id === itemId).map((p) => p.attachment_id)
const ncPhotosOf = (ncId: string) => ncPhotos.value.filter((p) => p.nonconformity_id === ncId).map((p) => p.attachment_id)
const activeTemplateLabel = computed(() => (active.value ? templateLabelOf(active.value.template_version_id) : ''))
const fvsNcsOf = (nodeId: string) => linkedFvsNcs(ncs.value, nodeId)
const activeFvsNcs = computed(() => (active.value ? linkedFvsNcs(ncs.value, active.value.wbs_node_id) : []))
const activeBlockingNcs = computed(() => (active.value ? blockingFvsNcs(ncs.value, active.value.wbs_node_id) : []))
const stepsForNc = (nc: NcRow) => ncSteps(nc.status, access.value, {
  canReturnToCorrection: !hasApprovedInspectionAfterNc(nc, inspections.value),
})

const detailServiceName = computed(() => {
  const d = detail.value
  if (!d) return '—'
  return d.payload?.service_name || nodeName(d.wbs_node_id)
})
const detailTemplateLabel = computed(() => {
  const d = detail.value
  if (!d) return ''
  return d.payload ? `${d.payload.template_name} · versão ${d.payload.template_version}` : templateLabelOf(d.template_version_id)
})
const detailAuthorName = computed(() => {
  const d = detail.value
  if (!d) return '—'
  return d.resultByName || (d.result_by ? personName(d.result_by) : '—')
})
const detailResultAt = computed(() => formatDateTime(detail.value?.payload?.result_at ?? detail.value?.result_at))
const detailNotes = computed(() => (detail.value?.payload ? detail.value.payload.notes : detail.value?.notes ?? null))
const detailReason = computed(() => (detail.value?.payload ? detail.value.payload.reason : detail.value?.reason ?? null))
const detailAnswers = computed<FrozenInspectionAnswer[]>(() => {
  const d = detail.value
  if (!d) return []
  if (d.payload) return d.payload.answers
  const raw = inspections.value.find((i) => i.id === d.id)?.answers ?? []
  const byItem = new Map(raw.map((a) => [a.item_id, a]))
  return itemsOf(d.template_version_id).map((item) => {
    const a = byItem.get(item.id)
    return {
      position: item.position,
      item_id: item.id,
      text: item.text,
      required: item.required,
      answer: a?.answer ?? null,
      justification: a?.justification ?? null,
    }
  })
})

// Cada troca de obra invalida as cargas anteriores: resposta atrasada de outra obra não entra na tela.
let generation = 0
let detailGeneration = 0

async function load(gen = generation) {
  const [s, i, n, t, np] = await Promise.all([
    listServices(props.orgId, props.projectId), listInspections(props.orgId, props.projectId),
    listNonconformities(props.orgId, props.projectId), listTemplates(props.orgId), listNcPhotos(props.orgId, props.projectId),
  ])
  if (gen !== generation) return
  ncPhotos.value = np
  services.value = s
  inspections.value = i
  ncs.value = n
  templates.value = t
}

watch([() => props.orgId, () => props.projectId], async () => {
  const gen = ++generation
  detailGeneration++
  project.value = null
  activeId.value = null
  detail.value = null
  loadingDetail.value = false
  editingNcId.value = null
  ncAction.value = {}
  for (const id of Object.keys(actionBase)) delete actionBase[id]
  ncReason.value = {}
  qualityReason.value = {}
  services.value = []
  inspections.value = []
  ncs.value = []
  error.value = ''
  // Ação nova: o aviso da anterior sai, para não ficar por cima do erro desta.
  notice.value = ''
  loading.value = true
  try {
    // Qualidade (FVS/NC) não guarda cópia no aparelho: no modo só leitura diz isso em vez de ficar carregando.
    if (readOnlyOffline.value) throw new Error('A qualidade (FVS e NC) não tem cópia neste aparelho. Conecte-se e entre de novo para ver.')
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

/** Sair da ficha aberta descarta o que não foi salvo: pergunta antes. */
const mayLeaveSheet = () => !(activeId.value && (markAnswersSaved.dirty() || reason.value.trim())) || window.confirm(LEAVE_MESSAGE)

function closeSheet() {
  if (mayLeaveSheet()) void leaveSheet()
}

function openInspection(ins: Inspection) {
  if (ins.id !== activeId.value && mayLeaveSheet()) showInspection(ins, rememberOpener())
}

function showInspection(ins: Inspection, back: () => Promise<void>) {
  backFromSheet = back
  activeId.value = ins.id
  void nextTick().then(() => sheetTitle.value?.focus())
  answers.value = Object.fromEntries(ins.answers.map((a) => [a.item_id, { answer: a.answer, justification: a.justification ?? '' }]))
  notes.value = ins.notes ?? ''
  markAnswersSaved()
  reason.value = ''
  severity.value = 'medium'
}

async function start(node: ServiceRow) {
  const templateId = chosenTemplate.value[node.id]
  if (!templateId) { error.value = 'Escolha o modelo de FVS.'; return }
  if (!mayLeaveSheet()) return
  const back = rememberOpener()
  let id = ''
  if (await run(async () => { id = await startInspection(node.id, templateId) }, 'FVS iniciada.')) {
    const ins = inspections.value.find((i) => i.id === id)
    if (ins) showInspection(ins, back)
  }
}

function answerOf(itemId: string): AnswerDraft {
  answers.value[itemId] ??= { answer: '', justification: '' }
  return answers.value[itemId]
}

async function save() {
  const ins = active.value
  if (ins && await run(() => saveAnswers(ins.id, answers.value, notes.value), 'Respostas salvas.')) markAnswersSaved()
}

async function openHistory(ins: Inspection) {
  const back = rememberOpener()
  const gen = ++detailGeneration
  const projectGen = generation
  loadingDetail.value = true
  error.value = ''
  // Ação nova: o aviso da anterior sai, para não ficar por cima do erro desta.
  notice.value = ''
  let showed = false
  try {
    const loaded = await getInspectionDetail(props.orgId, ins.id)
    if (gen !== detailGeneration || projectGen !== generation) return
    detail.value = loaded
    backFromDetail = back
    showed = true
  } catch (err) {
    if (gen === detailGeneration && projectGen === generation) error.value = errorMessage(err)
  } finally {
    if (gen === detailGeneration && projectGen === generation) loadingDetail.value = false
  }
  // A seção da consulta só aparece depois de loadingDetail voltar a falso: o foco vai ao título dela agora. Só se esta
  // chamada carregou: se a nova falhou, a consulta antiga continua na tela e o foco não vai a ela como se fosse a pedida.
  if (showed && gen === detailGeneration && projectGen === generation) {
    await nextTick()
    detailTitle.value?.focus()
  }
}

/** O que a última tentativa que chegou a pedir a conclusão levou, por FVS: só ela pode ter concluído. */
const sentConclusion = new Map<string, string>()
const conclusionText = (result: 'approved' | 'rejected') => JSON.stringify([result, answersPayload(answers.value), notes.value.trim(),
  reason.value.trim(), result === 'rejected' ? severity.value : null])
/** Respostas, observações e motivo no formato do que a FVS congela, para comparar a tela com o servidor. */
const frozenText = (answered: { item_id: string; answer: string | null; justification: string | null }[], note: string | null,
  why: string | null) => JSON.stringify([answered.filter((a) => a.answer)
  .map((a) => [a.item_id, a.answer, a.justification?.trim() || null]).sort(), note?.trim() || '', why?.trim() || ''])

async function conclude(result: 'approved' | 'rejected') {
  const ins = active.value
  if (!ins) return
  const problem = conclusionProblem(activeItems.value, answers.value, result, reason.value)
    ?? (photosUnknown.value ? null : photoProblem(activeItems.value, answers.value, inspectionPhotos.value))
  if (problem) { error.value = problem; return }
  if (result === 'approved') {
    const blocker = blockingFvsNcs(ncs.value, ins.wbs_node_id)[0]
    if (blocker) {
      error.value = blockingNcMessage(blocker)
      return
    }
  }
  if (!window.confirm(inspectionConfirmMessage(result))) return
  const ok = await run(async () => {
    const text = conclusionText(result)
    try {
      await saveAnswers(ins.id, answers.value, notes.value)
    } catch (err) {
      // Tentativa anterior já concluiu (a resposta se perdeu): a conclusão repetida devolve o mesmo hash.
      const saved = await inspectionStatus(ins.id)
      if (saved !== result) {
        // Já concluída no sentido contrário: diz o que está gravado em vez da recusa crua do servidor.
        if (saved === 'approved' || saved === 'rejected') {
          throw new Error(`Esta FVS já está ${saved === 'approved' ? 'aprovada' : 'reprovada'} e isso não muda. O que você digitou continua na tela, mas não foi gravado.`, { cause: err })
        }
        throw err
      }
      // Só vale como a mesma conclusão se nada mudou depois: a FVS concluída não muda e o digitado fica na tela.
      // Também confere o que o servidor congelou: outra aba da mesma pessoa pode ter concluído com outro texto.
      const frozen = sentConclusion.get(ins.id) === text ? (await getInspectionDetail(props.orgId, ins.id))?.payload : null
      if (!frozen || frozenText(frozen.answers, frozen.notes, frozen.reason)
        !== frozenText(answersPayload(answers.value), notes.value, reason.value)) {
        throw new Error('Esta FVS já foi concluída com um texto diferente do que está na tela, e o que foi gravado não se altera. O que está na tela não foi gravado: confira a ficha no histórico.', { cause: err })
      }
    }
    sentConclusion.set(ins.id, text)
    await concludeInspection(ins.id, result, reason.value, severity.value)
  }, result === 'approved' ? 'FVS aprovada e registrada.' : 'FVS reprovada. A NC foi aberta.')
  if (ok) await leaveSheet()
}

// Fotos da FVS em andamento: recarregadas a cada troca de ficha; resposta atrasada de outra ficha não entra.
watch(activeId, async (id) => {
  inspectionPhotos.value = []
  photosUnknown.value = false
  if (!id) return
  try {
    const rows = await listInspectionPhotos(id)
    if (activeId.value === id) inspectionPhotos.value = rows
  } catch (err) {
    if (activeId.value === id) { photosUnknown.value = true; error.value = errorMessage(err) }
  }
})

async function changePhoto(itemId: string | null, attachmentId: string, add: boolean) {
  const ins = active.value
  if (!ins) return
  const ok = await run(() => (add ? addInspectionPhoto : removeInspectionPhoto)(ins.id, itemId, attachmentId),
    add ? 'Foto anexada à FVS.' : 'Foto retirada da FVS. Ela continua no serviço.')
  if (!ok || activeId.value !== ins.id) return
  try {
    inspectionPhotos.value = await listInspectionPhotos(ins.id)
    photosUnknown.value = false
  } catch { photosUnknown.value = true }
}

async function attachNcPhoto(nc: NcRow, attachmentId: string) {
  await run(() => addNcPhoto(nc.id, attachmentId), 'Foto anexada à NC.')
}

function onCapture(status: CaptureStatus) {
  if (status.kind === 'error') { error.value = status.text; notice.value = '' } else { notice.value = status.text; error.value = '' }
}

async function discard() {
  const ins = active.value
  if (!ins) return
  if (!reason.value.trim()) { error.value = 'Escreva o motivo do descarte.'; return }
  if (!window.confirm(inspectionConfirmMessage('discarded'))) return
  if (await run(() => discardInspection(ins.id, reason.value), 'FVS descartada. Ela continua no histórico.')) await leaveSheet()
}

async function moveQuality(node: ServiceRow, to: 'in_correction' | 'awaiting_reinspection') {
  if (await run(() => changeQualityStatus(node.id, to, qualityReason.value[node.id] ?? ''), `Serviço: ${qualityLabels[to]}.`)) {
    delete qualityReason.value[node.id]
  }
}

/** Grava a diferença; no conflito, o que a outra pessoa gravou vira a nova base: salvar de novo é escolha de quem viu o aviso. */
async function saveNc(base: NcRow, patch: NcPatch) {
  try {
    await updateNonconformity(base, patch)
    // Já gravado: se o passo seguinte falhar, a nova tentativa parte daqui, e não acusa outra pessoa pelo próprio texto.
    Object.assign(base, patch)
  } catch (err) {
    if (err instanceof NcConflict) Object.assign(base, err.theirs)
    throw err
  }
}

const openedAction = (nc: NcRow) => (nc.id in actionBase ? actionBase[nc.id]! : nc.corrective_action)

function typeAction(nc: NcRow, value: string) {
  if (!(nc.id in actionBase)) actionBase[nc.id] = nc.corrective_action
  ncAction.value[nc.id] = value
}

/** Ação corretiva digitada que difere do que a pessoa abriu (ou do que ela já gravou). */
const actionTyped = (nc: NcRow) => {
  const typed = ncAction.value[nc.id]
  return typed !== undefined && typed.trim() !== (openedAction(nc) ?? '').trim()
}

function forgetAction(id: string) {
  delete ncAction.value[id]
  delete actionBase[id]
}

function startEditNc(nc: NcRow) {
  if (editingNcId.value === nc.id || (markNcEditSaved.dirty() && !window.confirm(LEAVE_MESSAGE))) return
  editBase = { ...nc, corrective_action: openedAction(nc) }
  editingNcId.value = nc.id
  ncEdit.value = {
    title: nc.title,
    description: nc.description ?? '',
    severity: nc.severity,
    probable_cause: nc.probable_cause ?? '',
    corrective_action: ncAction.value[nc.id] ?? nc.corrective_action ?? '',
    responsible_id: nc.responsible_id ?? '',
    due_on: nc.due_on ?? '',
    visible_to_client: nc.visible_to_client,
  }
  markNcEditSaved()
}

async function saveEditNc(nc: NcRow) {
  if (!ncEdit.value.title.trim()) { error.value = 'Informe o título da NC.'; return }
  const base = editBase ?? nc
  const ok = await run(() => saveNc(base, {
    title: ncEdit.value.title.trim(),
    description: ncEdit.value.description.trim() || null,
    severity: ncEdit.value.severity,
    probable_cause: ncEdit.value.probable_cause.trim() || null,
    corrective_action: ncEdit.value.corrective_action.trim() || null,
    responsible_id: ncEdit.value.responsible_id || null,
    due_on: ncEdit.value.due_on || null,
    visible_to_client: ncEdit.value.visible_to_client,
  }), 'NC atualizada.')
  if (ok) {
    forgetAction(nc.id)
    editingNcId.value = null
  }
}

async function stepNc(nc: NcRow, step: NcStep) {
  const why = ncReason.value[nc.id] ?? ''
  if (step.needsReason && !why.trim()) { error.value = 'Escreva o motivo desta mudança.'; return }
  // Encerrada ou cancelada, a ficha deixa de ser editável e o que está digitado sai da tela: pergunta antes.
  const final = step.to === 'closed' || step.to === 'cancelled'
  if (final && ((editingNcId.value === nc.id && markNcEditSaved.dirty()) || actionTyped(nc))
    && !window.confirm(LEAVE_MESSAGE)) return
  let saveBefore: (() => Promise<void>) | null = null
  if (step.to === 'resolved' && access.value.manager) {
    if (editingNcId.value === nc.id) {
      if (!ncEdit.value.title.trim()) { error.value = 'Informe o título da NC.'; return }
      if (!ncEdit.value.corrective_action.trim()) {
        error.value = 'Registre a ação corretiva antes de resolver.'
        return
      }
      const base = editBase ?? nc
      saveBefore = () => saveNc(base, {
        title: ncEdit.value.title.trim(),
        description: ncEdit.value.description.trim() || null,
        severity: ncEdit.value.severity,
        probable_cause: ncEdit.value.probable_cause.trim() || null,
        corrective_action: ncEdit.value.corrective_action.trim(),
        responsible_id: ncEdit.value.responsible_id || null,
        due_on: ncEdit.value.due_on || null,
        visible_to_client: ncEdit.value.visible_to_client,
      })
    } else {
      const draftAction = ncAction.value[nc.id]
      const effectiveAction = (draftAction ?? nc.corrective_action ?? '').trim()
      if (!effectiveAction) {
        error.value = 'Registre a ação corretiva antes de resolver.'
        return
      }
      if (draftAction !== undefined && effectiveAction !== (openedAction(nc) ?? '').trim()) {
        const base = { ...nc, corrective_action: openedAction(nc) }
        saveBefore = async () => {
          try { await saveNc(base, { corrective_action: effectiveAction }) } finally { actionBase[nc.id] = base.corrective_action }
        }
      }
    }
  }
  const ok = await run(async () => {
    if (saveBefore) await saveBefore()
    await changeNcStatus(nc.id, step.to, why)
  }, `NC: ${ncLabels[step.to]}.`)
  if (ok) {
    ncReason.value[nc.id] = ''
    // Sai da tela o que foi gravado ou descartado; avançar o status sem gravar mantém o texto digitado. Ação igual à base
    // não é texto da pessoa: ficaria como pendência falsa.
    if (saveBefore || final || !actionTyped(nc)) forgetAction(nc.id)
    if ((saveBefore || final) && editingNcId.value === nc.id) editingNcId.value = null
  }
}

async function saveAction(nc: NcRow) {
  const action = (ncAction.value[nc.id] ?? nc.corrective_action ?? '').trim() || null
  const base = { ...nc, corrective_action: openedAction(nc) }
  if (await run(() => saveNc(base, { corrective_action: action }), 'Ação corretiva salva.')) forgetAction(nc.id)
  else actionBase[nc.id] = base.corrective_action
}

// O reenvio com o mesmo pedido devolve a NC que já estava gravada, sem olhar o que foi digitado agora.
function differsFromSaved(saved: NcRow, f: NcInput) {
  const text = (value: string | null | undefined) => (value ?? '').trim()
  return text(saved.title) !== text(f.title) || text(saved.description) !== text(f.description) || saved.severity !== f.severity
    || (saved.wbs_node_id ?? '') !== f.nodeId || (saved.responsible_id ?? '') !== f.responsibleId
    || (saved.due_on ?? '') !== f.dueOn || saved.visible_to_client !== f.visibleToClient || saved.origin !== f.origin
}

async function createNc() {
  if (!ncForm.value.title.trim()) { error.value = 'Informe o título da NC.'; return }
  const requestId = ncRequestId.value
  const typed = { ...ncForm.value }
  if (await run(() => createNonconformity(props.projectId, typed, requestId), 'NC registrada.')) {
    const saved = ncs.value.find((nc) => nc.id === requestId)
    if (saved && differsFromSaved(saved, typed)) {
      // Resposta perdida e dados corrigidos antes de reenviar: a NC já existia com os dados do primeiro envio. O que está na tela
      // fica (nada some); um novo envio é outra NC, de propósito.
      notice.value = `A NC «${saved.title}» já tinha sido registrada, com os dados do primeiro envio: o que está na tela não foi gravado. `
        + 'Para corrigi-la, use "Editar NC" na lista; para registrar outra, toque em "Registrar" de novo.'
      ncRequestId.value = uuidv7()
      return
    }
    ncForm.value = emptyNc()
    markNcFormSaved()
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
    <p
      v-if="access.field && !access.manager && !access.canValidate"
      class="hint"
      role="note"
    >
      A ficha de verificação do serviço (FVS) é preenchida pelo profissional habilitado, como o engenheiro ou o responsável técnico.
      Ao terminar a execução de um serviço que exige inspeção, use "Concluir" na EAP: ele fica como "Execução finalizada"
      e aparece aqui como "Aguardando inspeção" até a inspeção ser aprovada.
    </p>
    <p>
      O sistema registra a ficha de verificação, o resultado, quem fez a inspeção e quando, com um código de integridade (hash).
      A aprovação registrada aqui é uma assinatura eletrônica simples (Lei 14.063/2020): não é assinatura qualificada
      e não substitui ART, RRT, TRT nem laudo. A decisão técnica continua com o profissional habilitado.
    </p>
    <div
      role="alert"
      :class="{ 'action-result': error }"
    >
      <p
        v-if="error"
        class="error"
      >
        {{ error }}
      </p>
    </div>
    <div
      role="status"
      :class="{ 'action-result': notice }"
    >
      <p v-if="notice">
        {{ notice }}
      </p>
    </div>
    <div role="status">
      <p v-if="loading">
        Carregando qualidade…
      </p>
    </div>
    <p v-if="!loading && !project && !error">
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
              <span
                v-for="nc in fvsNcsOf(s.id)"
                :key="nc.id"
                class="row-meta"
              >NC vinculada: {{ nc.title }} ({{ ncLabels[nc.status] }})</span>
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
                  :aria-label="`Continuar FVS: ${s.name}`"
                  :disabled="readOnlyOffline || busy"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  @click="openInspection(draftOf(s.id)!)"
                >
                  Continuar FVS
                </button>
                <span
                  v-else-if="draftOf(s.id)"
                  class="tag"
                >FVS em preenchimento por outra pessoa</span>
                <template v-else>
                  <p
                    v-if="!published.length"
                    class="hint"
                  >
                    Nenhum modelo de FVS publicado.
                    <template v-if="access.manager">
                      Publique um modelo em
                      <RouterLink :to="`/org/${orgId}/modelos-fvs`">Modelos de FVS</RouterLink>
                      para iniciar a inspeção.
                    </template>
                    <template v-else>
                      Peça a quem administra a empresa ou a um profissional com permissão para publicar modelos de FVS que publique um modelo em "Modelos de FVS".
                    </template>
                  </p>
                  <label>Modelo
                    <select
                      v-model="chosenTemplate[s.id]"
                      :aria-label="`Modelo da FVS: ${s.name}`"
                    >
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
                    :aria-label="`Iniciar FVS: ${s.name}`"
                    :disabled="readOnlyOffline || busy || !published.length"
                    :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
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
                :aria-label="`Ver FVS em andamento: ${s.name}`"
                :disabled="readOnlyOffline || busy"
                :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                @click="openInspection(draftOf(s.id)!)"
              >
                Ver FVS em andamento
              </button>
              <template v-if="open && (access.manager || access.field) && ['rejected', 'in_correction'].includes(s.quality_status ?? '')">
                <div>
                  <label>Observação (opcional) <input
                    v-model="qualityReason[s.id]"
                    maxlength="1000"
                    :aria-label="`Observação (opcional): ${s.name}`"
                    :disabled="busy"
                  ></label>
                  <p class="hint">
                    {{ LGPD_FIELD_HINT }}
                  </p>
                </div>
                <button
                  v-if="s.quality_status === 'rejected'"
                  class="button-secondary"
                  type="button"
                  :aria-label="`Iniciar correção: ${s.name}`"
                  :disabled="readOnlyOffline || busy"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  @click="moveQuality(s, 'in_correction')"
                >
                  Iniciar correção
                </button>
                <button
                  v-else
                  class="button-secondary"
                  type="button"
                  :aria-label="`Pedir reinspeção: ${s.name}`"
                  :disabled="readOnlyOffline || busy"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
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

      <div role="status">
        <div
          v-if="active && activeBlockingNcs.length"
          id="ficha-aviso"
          class="warning"
        >
          <p
            v-for="nc in activeBlockingNcs"
            :key="nc.id"
          >
            {{ blockingNcMessage(nc) }}
          </p>
        </div>
      </div>

      <form
        v-if="active"
        aria-labelledby="ficha-title"
        @submit.prevent="save"
      >
        <fieldset
          :disabled="readOnlyOffline || busy || active.created_by !== access.userId"
          :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
        >
          <legend
            id="ficha-title"
            ref="sheetTitle"
            tabindex="-1"
            :aria-describedby="active && activeBlockingNcs.length ? 'ficha-aviso' : undefined"
          >
            FVS: {{ nodeName(active.wbs_node_id) }} · tentativa {{ active.attempt }}
          </legend>
          <p>{{ activeTemplateLabel }}. Checklist editável pela empresa: ponto de partida, validar com o RT.</p>
          <div
            v-if="activeFvsNcs.length"
            class="notice"
          >
            <p
              v-for="nc in activeFvsNcs"
              :key="nc.id"
            >
              NC vinculada ao serviço {{ nodeName(active.wbs_node_id) }}: <strong>{{ nc.title }}</strong> — {{ ncLabels[nc.status] }}.
            </p>
          </div>
          <fieldset
            v-for="item in activeItems"
            :key="item.id"
          >
            <legend>
              {{ item.position }}. {{ item.text }}{{ item.required ? '' : ' (opcional)' }}{{ item.requires_photo ? ' · foto obrigatória' : '' }}
            </legend>
            <label
              v-for="(label, value) in answerLabels"
              :key="value"
              class="check"
            ><input
              v-model="answerOf(item.id).answer"
              type="radio"
              :name="`item-${item.id}`"
              :value="value"
            > {{ label }}</label>
            <template v-if="answerOf(item.id).answer && answerOf(item.id).answer !== 'conforming'">
              <label>
                {{ answerOf(item.id).answer === 'non_conforming' ? 'Descreva o problema' : 'Por que não se aplica' }}
                <input
                  v-model="answerOf(item.id).justification"
                  maxlength="1000"
                  required
                >
              </label>
              <p class="hint">
                {{ LGPD_FIELD_HINT }}
              </p>
            </template>
            <EvidencePhotos
              v-if="item.requires_photo || photosOf(item.id).length || answerOf(item.id).answer === 'non_conforming'"
              :org-id="orgId"
              :project-id="projectId"
              :node-id="active.wbs_node_id"
              :node-name="nodeName(active.wbs_node_id)"
              :hidden-work="activeHidden"
              label="Fotos do item"
              :selected="photosOf(item.id)"
              :editable="open"
              removable
              @add="changePhoto(item.id, $event, true)"
              @remove="changePhoto(item.id, $event, false)"
              @status="onCapture"
            />
          </fieldset>
          <p
            v-if="activeHidden"
            class="hint"
          >
            Serviço oculto: a aprovação exige ao menos uma foto na FVS, se a empresa mantiver essa regra ligada.
          </p>
          <EvidencePhotos
            :org-id="orgId"
            :project-id="projectId"
            :node-id="active.wbs_node_id"
            :node-name="nodeName(active.wbs_node_id)"
            :hidden-work="activeHidden"
            label="Fotos gerais da FVS"
            :selected="photosOf(null)"
            :editable="open"
            removable
            @add="changePhoto(null, $event, true)"
            @remove="changePhoto(null, $event, false)"
            @status="onCapture"
          />
          <label>Observações <textarea
            v-model="notes"
            maxlength="2000"
            rows="2"
          /></label>
          <p class="hint">
            {{ LGPD_FIELD_HINT }}
          </p>
          <button>Salvar respostas</button>
          <label>Gravidade da NC, se reprovar
            <select v-model="severity">
              <option
                v-for="(label, value) in severityLabels"
                :key="value"
                :value="value"
              >{{ label }}</option>
            </select>
          </label>
        </fieldset>
        <fieldset
          v-if="active.created_by === access.userId || access.manager"
          :disabled="readOnlyOffline || busy"
          :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
        >
          <label>Motivo (obrigatório para reprovar ou descartar) <input
            v-model="reason"
            maxlength="1000"
          ></label>
          <p class="hint">
            {{ LGPD_FIELD_HINT }}
          </p>
        </fieldset>
        <fieldset
          :disabled="readOnlyOffline || busy || active.created_by !== access.userId"
          :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
        >
          <p>
            Ao concluir, você registra o resultado com assinatura eletrônica simples (Lei 14.063/2020), com data, hora
            e hash. Não é assinatura qualificada, laudo nem substitui ART, RRT ou TRT.
          </p>
          <div class="actions">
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
          </div>
        </fieldset>
        <button
          v-if="active.created_by === access.userId || access.manager"
          class="button-secondary"
          type="button"
          :disabled="readOnlyOffline || busy"
          :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
          @click="discard"
        >
          Descartar FVS
        </button>
        <button
          class="button-secondary"
          type="button"
          @click="closeSheet"
        >
          Fechar ficha
        </button>
      </form>

      <section aria-labelledby="hist-title">
        <h2
          id="hist-title"
          ref="histTitle"
          tabindex="-1"
        >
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
              <button
                class="button-secondary"
                type="button"
                :aria-label="`Ver FVS: ${nodeName(i.wbs_node_id)} · tentativa ${i.attempt}`"
                :disabled="readOnlyOffline || busy || loadingDetail"
                :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                @click="openHistory(i)"
              >
                Ver FVS
              </button>
            </div>
          </li>
        </ul>
        <div role="status">
          <p v-if="loadingDetail">
            Carregando FVS…
          </p>
        </div>
        <section
          v-if="detail && !loadingDetail"
          class="notice"
          aria-labelledby="hist-detail-title"
        >
          <h3
            id="hist-detail-title"
            ref="detailTitle"
            tabindex="-1"
          >
            FVS: {{ detailServiceName }} · tentativa {{ detail.attempt }} ({{ inspectionLabels[detail.status] }})
          </h3>
          <dl class="detail-meta">
            <div>
              <dt>Modelo e versão</dt>
              <dd>{{ detailTemplateLabel || '—' }}</dd>
            </div>
            <div>
              <dt>Autor do resultado</dt>
              <dd>{{ detailAuthorName }}</dd>
            </div>
            <div>
              <dt>Data e hora</dt>
              <dd>{{ detailResultAt }}</dd>
            </div>
            <div>
              <dt>Observações</dt>
              <dd>{{ detailNotes || '—' }}</dd>
            </div>
            <div>
              <dt>Motivo</dt>
              <dd>{{ detailReason || '—' }}</dd>
            </div>
            <div>
              <dt>Hash SHA-256</dt>
              <dd><code class="hash-full">{{ detail.content_hash || '—' }}</code></dd>
            </div>
          </dl>
          <h4>Itens verificados</h4>
          <p v-if="!detailAnswers.length">
            Nenhum item registrado nesta FVS.
          </p>
          <ul
            v-else
            class="list"
          >
            <li
              v-for="item in detailAnswers"
              :key="item.item_id"
            >
              <div class="row-main">
                <strong>{{ item.position }}. {{ item.text }}{{ item.required ? '' : ' (opcional)' }}</strong>
                <span
                  v-if="item.justification"
                  class="row-meta"
                >Justificativa: {{ item.justification }}</span>
                <EvidencePhotos
                  v-if="item.photos?.length"
                  :org-id="orgId"
                  :project-id="projectId"
                  :node-id="detail.wbs_node_id"
                  :node-name="detailServiceName"
                  label="Fotos do item"
                  :selected="item.photos"
                  :editable="false"
                  :removable="false"
                />
              </div>
              <div class="row-aside">
                <span
                  class="tag"
                  :class="{
                    'tag-ok': item.answer === 'conforming',
                    'tag-alerta': item.answer === 'non_conforming',
                  }"
                >{{ item.answer ? answerLabels[item.answer] : 'Não respondido' }}</span>
              </div>
            </li>
          </ul>
          <EvidencePhotos
            v-if="detail.payload?.photos.length"
            :org-id="orgId"
            :project-id="projectId"
            :node-id="detail.wbs_node_id"
            :node-name="detailServiceName"
            label="Fotos gerais da FVS"
            :selected="detail.payload.photos"
            :editable="false"
            :removable="false"
          />
          <button
            class="button-secondary"
            type="button"
            @click="closeDetail"
          >
            Fechar consulta
          </button>
        </section>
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
                style="white-space: pre-line"
              >{{ nc.description }}</span>
              <span
                v-if="nc.probable_cause"
                class="row-meta"
              >Causa provável: {{ nc.probable_cause }}</span>
              <span
                v-if="nc.visible_to_client"
                class="tag"
              >Visível ao cliente</span>
              <span
                v-if="['high', 'critical'].includes(nc.severity) && !nc.visible_to_client"
                class="tag"
              >Gravidade alta e oculta do cliente: avalie informar</span>
              <EvidencePhotos
                v-if="nc.wbs_node_id && (ncPhotosOf(nc.id).length || (open && access.manager && !['closed', 'cancelled'].includes(nc.status)))"
                :org-id="orgId"
                :project-id="projectId"
                :node-id="nc.wbs_node_id"
                :node-name="nodeName(nc.wbs_node_id)"
                :hidden-work="!!services.find((s) => s.id === nc.wbs_node_id)?.is_hidden_work"
                label="Fotos da NC"
                :selected="ncPhotosOf(nc.id)"
                :editable="open && access.manager && !['closed', 'cancelled'].includes(nc.status)"
                :removable="false"
                @add="attachNcPhoto(nc, $event)"
                @status="onCapture"
              />
              <template v-if="open && access.manager && !['closed', 'cancelled'].includes(nc.status)">
                <form
                  v-if="editingNcId === nc.id"
                  class="inline-form"
                  @submit.prevent="saveEditNc(nc)"
                >
                  <fieldset
                    :disabled="readOnlyOffline || busy"
                    :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  >
                    <legend>Editar não conformidade</legend>
                    <label>Título <input
                      v-model="ncEdit.title"
                      maxlength="200"
                      required
                    ></label>
                    <label>Descrição <textarea
                      v-model="ncEdit.description"
                      maxlength="4000"
                      rows="2"
                    /></label>
                    <p class="hint">
                      Descreva o problema técnico. {{ LGPD_FIELD_HINT }}
                    </p>
                    <label>Gravidade
                      <select v-model="ncEdit.severity">
                        <option
                          v-for="(label, value) in severityLabels"
                          :key="value"
                          :value="value"
                        >{{ label }}</option>
                      </select>
                    </label>
                    <label>Causa provável <textarea
                      v-model="ncEdit.probable_cause"
                      maxlength="2000"
                      rows="2"
                    /></label>
                    <p class="hint">
                      {{ LGPD_FIELD_HINT }}
                    </p>
                    <label>Ação corretiva <textarea
                      v-model="ncEdit.corrective_action"
                      maxlength="2000"
                      rows="2"
                    /></label>
                    <p class="hint">
                      {{ LGPD_FIELD_HINT }}
                    </p>
                    <label>Responsável
                      <select v-model="ncEdit.responsible_id">
                        <option value="">Sem responsável</option>
                        <option
                          v-for="p in people"
                          :key="p.id"
                          :value="p.id"
                        >{{ p.name }}</option>
                      </select>
                    </label>
                    <label>Prazo <input
                      v-model="ncEdit.due_on"
                      type="date"
                      lang="pt-BR"
                    ></label>
                    <label class="check"><input
                      v-model="ncEdit.visible_to_client"
                      type="checkbox"
                    > Visível ao cliente</label>
                    <div class="actions">
                      <button>Salvar alterações</button>
                      <button
                        class="button-secondary"
                        type="button"
                        @click="editingNcId = null"
                      >
                        Cancelar
                      </button>
                    </div>
                  </fieldset>
                </form>
                <template v-else>
                  <label :for="`acao-${nc.id}`">Ação corretiva</label>
                  <input
                    :id="`acao-${nc.id}`"
                    :value="ncAction[nc.id] ?? nc.corrective_action ?? ''"
                    :aria-label="`Ação corretiva: ${nc.title}`"
                    :disabled="busy"
                    @input="typeAction(nc, ($event.target as HTMLInputElement).value)"
                  >
                  <button
                    class="button-secondary"
                    type="button"
                    :aria-label="`Salvar ação: ${nc.title}`"
                    :disabled="readOnlyOffline || busy"
                    :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                    @click="saveAction(nc)"
                  >
                    Salvar ação
                  </button>
                  <p class="hint">
                    {{ LGPD_FIELD_HINT }}
                  </p>
                  <button
                    class="button-secondary"
                    type="button"
                    :aria-label="`Editar NC: ${nc.title}`"
                    :disabled="readOnlyOffline || busy"
                    :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                    @click="startEditNc(nc)"
                  >
                    Editar NC
                  </button>
                </template>
              </template>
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
              <template v-if="open && stepsForNc(nc).length">
                <div>
                  <label>Motivo <input
                    v-model="ncReason[nc.id]"
                    :maxlength="nc.origin === 'fvs' ? NC_FVS_REASON_MAX : 1000"
                    :aria-label="`Motivo: ${nc.title}`"
                    :disabled="busy"
                  ></label>
                  <p class="hint">
                    {{ LGPD_FIELD_HINT }}
                  </p>
                </div>
                <button
                  v-for="step in stepsForNc(nc)"
                  :key="step.to"
                  class="button-secondary"
                  type="button"
                  :aria-label="`${step.label}: ${nc.title}`"
                  :disabled="readOnlyOffline || busy"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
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
          :disabled="readOnlyOffline || busy"
          :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
          @click="showNcForm = !showNcForm"
        >
          Registrar NC
        </button>
        <form
          v-if="open && access.manager && showNcForm"
          @submit.prevent="createNc"
        >
          <fieldset
            :disabled="readOnlyOffline || busy"
            :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
          >
            <legend>Nova não conformidade</legend>
            <label>Título <input
              v-model="ncForm.title"
              maxlength="200"
              required
            ></label>
            <label>Descrição <textarea
              v-model="ncForm.description"
              maxlength="4000"
              rows="2"
            /></label>
            <p class="hint">
              Descreva o problema técnico. {{ LGPD_FIELD_HINT }}
            </p>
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
            <label class="check"><input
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

<style scoped>
/* O rádio fica do tamanho da caixa de marcar, não da largura da linha. */
.check input[type="radio"] {
  width: 1.25rem;
  height: 1.25rem;
  min-height: 0;
  margin: 0 0.625rem 0 0;
  accent-color: var(--nanquim);
  flex: none;
}
.detail-meta {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: 0.75rem 1.25rem;
  margin: 0.75rem 0 1.25rem;
}
.detail-meta dt {
  font-size: 0.8125rem;
  color: var(--texto-2);
}
.detail-meta dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.hash-full {
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
</style>
