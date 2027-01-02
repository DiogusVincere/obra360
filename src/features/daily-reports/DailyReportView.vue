<script setup lang="ts">
import { readOnlyOffline } from '@/features/offline/readOnlyMode'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '@/features/auth/session'
import { BACKGROUND_READ_LIMIT_MS, cachedRead } from '@/features/offline/cache'
import { allPreferRefusal, classifyFailure } from '@/features/offline/errors'
import { discard, syncState } from '@/features/offline/sync'
import { useOutbox } from '@/features/offline/useOutbox'
import { workspaceAccess } from '@/features/projects/access'
import { errorMessage } from '@/shared/lib/errors'
import { formatDateTime } from '@/shared/lib/format'
import { trackUnsavedEdits } from '@/shared/lib/unsavedEdits'
import { uuidv7 } from '@/shared/lib/uuid'
import PhotoButton from '@/features/photos/PhotoButton.vue'
import type { CaptureStatus } from '@/features/photos/useCapture'
import PageStamp from '@/shared/ui/PageStamp.vue'
import LazyRdoPdfExport from './LazyRdoPdfExport.vue'
import { addAddendum, canSendPhotos, closeReport, listReportDates, listServiceOptions, readProject, readReport } from './api'
import { chainedAfter, confirmedDraft, discardQuestion, keepAddendum, keptAddendum, keptAddendumId, matchesRdo, ownRevision, pendingDraft, persistDraftForOwner, queueDraft, type Recovered } from './offline'
import { onIdentityTransition, switching } from '@/features/auth/transition'
import type { Addendum, DraftInput, Equipment, Report, ReportService, ServiceOption, Weather, Workforce } from './api'

const props = defineProps<{ orgId: string; projectId: string }>()
const session = useSessionStore()
const route = useRoute()
const { pending, failed } = useOutbox(computed(() => session.user?.id))
const climates: Record<Weather, string> = { sun: 'Ensolarado', cloud: 'Nublado', rain: 'Chuva', storm: 'Tempestade' }
const shifts = [
  { label: 'Manhã', weather: 'morning', workable: 'workableMorning', note: 'morningNote' },
  { label: 'Tarde', weather: 'afternoon', workable: 'workableAfternoon', note: 'afternoonNote' },
] as const
const closureNotice = 'O fechamento registra uma assinatura eletrônica simples (Lei 14.063/2020), com autoria, data e hora do servidor e hash SHA-256. A validação técnica do conteúdo cabe ao responsável técnico. O registro tem finalidade documental e a responsabilidade técnica continua vinculada à ART, RRT ou TRT aplicável.'
function today() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  return ['year', 'month', 'day'].map((role) => parts.find((part) => part.type === role)?.value).join('-')
}
function weatherLabel(weather: Weather | null) {
  return weather ? climates[weather] : 'Clima não informado'
}

function displayDay(value: string) {
  const [year, month, day] = value.split('-')
  return `${day}/${month}/${year}`
}
const dateInput = ref(today())
const date = ref(dateInput.value)
const project = ref<Awaited<ReturnType<typeof readProject>>>(null)
const report = ref<Report | null>(null)
const reportDates = ref<Awaited<ReturnType<typeof listReportDates>>>([])
const serviceOptions = ref<ServiceOption[]>([])
const pickedService = ref('')
// Cópia local ou do app anterior sem as listas: não se sabe o que o servidor tem, então elas não são enviadas.
const sidesKnown = ref(true)
const canPhoto = ref(false)
// Lista de serviços que não carregou não esconde o botão de foto: o servidor decide no envio.
const optionsKnown = ref(false)
const capturing = ref(0)
// Houve serviço ou foto no carregamento: enviar lista vazia então significa remover.
let loadedSides = false
const addenda = ref<Addendum[]>([])
const suggestedFrom = ref<string | null>(null)
const suggestedWorkforce = ref(false)
const suggestedEquipment = ref(false)
const extraNotes = [
  { label: 'Materiais recebidos', key: 'materialsNote', hint: 'Ex.: 40 sacos de cimento, NF 1234, 14h' },
  { label: 'Visitas', key: 'visitsNote', hint: 'Ex.: fiscalização, projetista, cliente (função e horário)' },
  { label: 'Ocorrências', key: 'occurrencesNote', hint: 'Ex.: chuva parou a concretagem às 15h' },
  { label: 'Pendências', key: 'pendingNote', hint: 'Ex.: aguardando liberação do projeto de elétrica' },
  { label: 'Plano do dia seguinte', key: 'nextDayPlan', hint: 'Ex.: iniciar alvenaria do 2º pavimento' },
] as const
const form = ref({
  id: uuidv7(), revision: 0, morning: null as Weather | null, afternoon: null as Weather | null,
  workableMorning: null as boolean | null, workableAfternoon: null as boolean | null, workforce: [] as Workforce[],
  morningNote: '', afternoonNote: '', noActivity: false,
  equipment: [] as Equipment[], services: [] as ReportService[], photos: [] as string[], materialsNote: '', visitsNote: '', occurrencesNote: '', pendingNote: '', nextDayPlan: '',
})
const saved = ref('')
const dirty = computed(() => JSON.stringify(form.value) !== saved.value)
// Segura a recarga do app (pwa.ts) e faz a troca de tela perguntar (unsavedGuard.ts). Sem obra carregada ou com a gravação
// já confirmada à espera da releitura, "dirty" não é texto a perder. Foto em captura conta até entrar na lista do RDO.
// Adendo igual ao guardado no aparelho volta sozinho depois da recarga: também não há o que perder.
const addendumKept = () => !!ownerId && !!report.value && addendum.value === keptAddendum(ownerId, report.value.id)
trackUnsavedEdits(() => (dirty.value && !!project.value && !closed.value && !refreshRequired.value) 
  || (!!addendum.value.trim() && !addendumKept()) || !!capturing.value)
const conflictingWorkforce = computed(() => form.value.noActivity && form.value.workforce.some((entry) => entry.quantity > 0))
const closed = computed(() => report.value?.status === 'closed')
const canManage = ref(false)
const loading = ref(false)
const refreshRequired = ref(false)
// Gravação feita que a releitura obrigatória ainda precisa mostrar; só então o aviso aparece e a edição volta.
type Snapshot = Awaited<ReturnType<typeof readReport>>
let awaitedWrite: { message: string; landed: (data: Snapshot) => boolean } | null = null
const OFFLINE_AFTER_WRITE = 'Gravação confirmada. A tela ainda não foi atualizada: isso acontece quando o servidor responder; se não, toque em “Tentar carregar novamente”.'
const busy = ref(false)
const online = ref(navigator.onLine)
const error = ref('')
const notice = ref('')
// Tela montada com a cópia do aparelho (sem rede): aviso com a data, como na EAP. A origem de cada leitura decide o
// texto: o dia salvo no aparelho, o dia que não está no aparelho (formulário vazio; em só leitura, sem formulário) ou só
// os dados da obra.
const fromCache = ref(false)
const cachedAt = ref<string | null>(null)
const cacheSource = ref<'dia' | 'dia-ausente' | 'sem-copia' | 'obra' | null>(null)
// Leituras da carga atual: canceladas quando outra carga começa, a conta muda ou a tela sai.
let reads = new AbortController()
// Aviso de rascunho no aparelho: só vale enquanto o rascunho desta data ainda estiver na fila.
const QUEUED_NOTICE = 'Rascunho salvo neste aparelho. Ele será enviado automaticamente, com o app aberto; você pode continuar trabalhando.'
const queuedNotice = ref(false)
// A resposta do servidor trouxe outra revisão do RDO enquanto havia edição aberta (o texto digitado não é trocado).
const changedOnServer = ref(false)
const addendum = ref('')
const addendumId = ref(uuidv7())
const queuedHere = computed(() => pending.value.some((op) => matchesRdo(op, props.orgId, props.projectId, date.value)))
const failedHere = computed(() => failed.value.find((op) => matchesRdo(op, props.orgId, props.projectId, date.value)))
// Edições feitas depois do envio recusado e bloqueadas por ele: o texto mais novo está nelas, não no recusado.
const newerHere = computed(() => failedHere.value ? chainedAfter(pending.value, failedHere.value) : [])
// Só há pendente encadeado bloqueado pelo erro (nenhum outro envio do RDO na fila): dá para recuperar.
const onlyNewerQueued = computed(() => newerHere.value.length > 0
  && newerHere.value.length === pending.value.filter((op) => matchesRdo(op, props.orgId, props.projectId, date.value)).length)
const rejectedDraft = computed(() => (newerHere.value.at(-1)?.payload ?? failedHere.value?.payload) as DraftInput | undefined)
// Envio recusado aberto para revisão: fica na fila até o novo rascunho ser salvo (a aba pode ser encerrada antes).
const recovering = ref('')
// Edições encadeadas (mais novas) cujo texto foi recuperado junto com o envio recusado.
const recoveredNewer = ref<Recovered | null>(null)
const reviewing = computed(() => !!failedHere.value && failedHere.value.op_id === recovering.value)
const blockedByRefusal = computed(() => !!failedHere.value && !reviewing.value)
const refusedPhotos = computed(() => failed.value.filter((op) => form.value.photos.includes(op.op_id))
  .map((op) => ({ number: form.value.photos.indexOf(op.op_id) + 1, reason: op.last_error })))
const writable = computed(() => !!project.value && !project.value.archived_at
  && !['archived', 'cancelled'].includes(project.value.status) && !readOnlyOffline.value)
let loadRequest = 0

function updateOnline() { online.value = navigator.onLine }
function readOverNetwork<T>(read: () => Promise<T>, force = false): Promise<T> {
  if (!force && !navigator.onLine) throw Object.assign(new Error('Sem conexão'), { status: 0 })
  return read()
}
// Sair da tela no meio da captura (link ou voltar do celular) perderia o vínculo da foto com o RDO.
// Guarda do próprio router (e não onBeforeRouteLeave) para não engordar o pacote compartilhado com o portal.
const stopLeaveGuard = useRouter().beforeEach(() => {
  if (!capturing.value) return true
  notice.value = 'Aguarde a foto ser salva antes de sair desta tela.'
  return false
})
onMounted(() => {
  window.addEventListener('online', updateOnline)
  window.addEventListener('offline', updateOnline)
})
onUnmounted(() => {
  loadRequest++
  reads.abort()
  stopTransitionHook()
  stopLeaveGuard()
  window.removeEventListener('online', updateOnline)
  window.removeEventListener('offline', updateOnline)
})

function applyDraft(input: DraftInput, base: Pick<DraftInput, 'id' | 'revision'> = input) {
  form.value = { id: base.id, revision: base.revision, morning: input.morning, afternoon: input.afternoon,
    workableMorning: input.workableMorning, workableAfternoon: input.workableAfternoon,
    morningNote: input.morningNote, afternoonNote: input.afternoonNote, noActivity: input.noActivity,
    workforce: input.workforce.map((entry) => ({ ...entry })),
    // Envios antigos da fila não têm os campos novos: mantém o que veio do servidor.
    equipment: input.equipment ? input.equipment.map((entry) => ({ ...entry })) : form.value.equipment,
    services: input.services ? input.services.map((entry) => ({ ...entry })) : form.value.services,
    photos: input.photos ? [...input.photos] : form.value.photos,
    materialsNote: input.materialsNote ?? form.value.materialsNote, visitsNote: input.visitsNote ?? form.value.visitsNote,
    occurrencesNote: input.occurrencesNote ?? form.value.occurrencesNote, pendingNote: input.pendingNote ?? form.value.pendingNote,
    nextDayPlan: input.nextDayPlan ?? form.value.nextDayPlan,
  }
  suggestedFrom.value = null
  suggestedWorkforce.value = false
  suggestedEquipment.value = false
}

function resetAddendum() {
  if (session.user && report.value) keepAddendum(session.user.id, report.value.id, '')
  addendum.value = ''
  addendumId.value = uuidv7()
}

/** Nas leituras de apoio (permissão de foto, lista de serviços), só permissão negada ou login vencido é recusa. */
function isRefusal(err: unknown) {
  const { code, status } = (err ?? {}) as { code?: unknown; status?: unknown }
  return classifyFailure(err) === 'session' || code === '42501' || status === 403
}
/** Qualquer outra falha vira "não se sabe" e não derruba o RDO. */
function unknownUnlessRefused(err: unknown) {
  if (isRefusal(err)) throw err
  return null
}
/** Login vencido com texto digitado ou foto sendo preparada: a tela fica, para o rascunho poder ser guardado. Permissão negada sempre limpa. */
const keepsTyped = (err: unknown) => (dirty.value || !!capturing.value) && classifyFailure(err) === 'session'
/** Recusa do servidor (401/403) que chega depois de a tela usar a cópia: sai do dado guardado e mostra o erro. */
function lateRefusal(request: number) {
  return (err: unknown) => {
    if (request !== loadRequest) return
    // Encerra a carga: a outra leitura dela, se chegar depois, não traz de volta a cópia recusada.
    loadRequest++
    loading.value = false
    error.value = errorMessage(err)
    if (keepsTyped(err)) return
    project.value = null
    report.value = null
    fromCache.value = false
    cacheSource.value = null
  }
}
/**
 * force: ignora o "sem rede" do navegador (que às vezes erra: VPN, WebView) e tenta o servidor ("Tentar de novo").
 * keepEdits: o "Tentar de novo" não sobrescreve o que a pessoa está digitando nem disputa com uma gravação em curso.
 */
async function load(requireFresh = false, force = false, keepEdits = false, timeoutMs?: number) {
  const request = ++loadRequest
  reads.abort()
  reads = new AbortController()
  const { signal } = reads
  const { orgId, projectId } = props
  const selected = date.value
  const userId = session.user?.id ?? null
  if (!userId) {
    loading.value = false
    return false
  }
  loading.value = true
  error.value = ''
  let show: ((keep: boolean) => Promise<boolean>) | null = null
  try {
    // Resposta que chega depois de a tela usar a cópia: mostra o valor novo sem mexer no que a pessoa está digitando. Com
    // releitura obrigatória pendente a edição está travada, e é esta resposta que a libera.
    const onLateValue = () => {
      if (request !== loadRequest || !show) return
      // Cópia ainda não exibida (carregando): não há edição a manter, e o formulário vazio precisa ser preenchido.
      const keep = !refreshRequired.value && (keepEdits || !loading.value)
      show(keep).then((shown) => { if (shown && requireFresh) error.value = '' }, (err: unknown) => {
        if (!requireFresh) lateRefusal(request)(err)
      })
    }
    const options = { force, timeoutMs, signal, onLateRefusal: lateRefusal(request), onLateValue }
    // A lista de serviços é um apoio: carrega ao lado, sem segurar o RDO (sem rede e sem cópia dela, ele continua
    // editável). Recusa do servidor segue a regra das outras leituras.
    const supportRefusal = (err: unknown) => { if (isRefusal(err)) lateRefusal(request)(err) }
    const services = cachedRead(`rdo:services:${orgId}:${projectId}`, userId, (s) => readOverNetwork(() =>
      listServiceOptions(orgId, projectId, s), force), undefined, undefined, { ...options, onLateRefusal: supportRefusal, onLateValue: () => void showServices() })
    const showServices = () => services.then(({ value }) => {
      if (request !== loadRequest) return
      serviceOptions.value = value
      optionsKnown.value = true
    }, supportRefusal)
    void showServices()
    // Recusa de uma leitura vence a falha de rede de outra (permissão revogada não cai na cópia).
    const [workspace, day] = await allPreferRefusal([
      cachedRead(`rdo:${orgId}:${projectId}`, userId, (s) => readOverNetwork(() => allPreferRefusal([
        readProject(orgId, projectId, s), workspaceAccess(orgId, s), listReportDates(orgId, projectId, s),
        // Sem esta resposta, o servidor decide no envio da foto.
        canSendPhotos(orgId, projectId, userId, s).catch(unknownUnlessRefused)]), force),
      undefined, undefined, options),
      cachedRead(`rdo:${orgId}:${projectId}:${selected}`, userId, (s) => readOverNetwork(() =>
        readReport(orgId, projectId, selected, s), force), undefined, undefined, options).catch((err: unknown) => {
        if (requireFresh || classifyFailure(err) !== 'network') throw err
        return { fromCache: true, savedAt: null, value: { report: null, workforce: [], equipment: [], services: [] as ReportService[], photos: [] as string[], addenda: [], suggestedFrom: null } }
      }),
    ])
    show = async (keep) => {
      if (requireFresh && (workspace.fromCache || day.fromCache)) {
        throw Object.assign(new Error('Conexão indisponível.'), { status: 0 })
      }
      const [queued, confirmed] = day.value.report?.status !== 'closed' ? await Promise.all([
        pendingDraft(userId, orgId, projectId, selected), confirmedDraft(userId, orgId, projectId, selected),
      ]) : []
      if (request !== loadRequest) return false
      // Lidos só depois da espera: daqui até aplicar não há outra, e a exibição que termina por último mostra o mais novo.
      const [projectRow, access, dates, member] = workspace.value
      const data = day.value
      const closed = data.report?.status === 'closed'
      if (!projectRow || !access.staff) throw new Error('Obra indisponível.')
      if (requireFresh && awaitedWrite && !awaitedWrite.landed(data)) throw new Error('A releitura ainda não mostra a gravação.')
      project.value = projectRow
      fromCache.value = workspace.fromCache || day.fromCache
      cacheSource.value = day.fromCache ? (day.savedAt ? 'dia' : readOnlyOffline.value && !queued && !confirmed ? 'sem-copia' : 'dia-ausente') : workspace.fromCache ? 'obra' : null
      cachedAt.value = cacheSource.value === 'obra' ? workspace.savedAt : day.savedAt
      canManage.value = access.edit
      // Cópia de antes desta leitura não a traz: também é "não se sabe".
      canPhoto.value = access.edit || member !== false
      report.value = data.report
      reportDates.value = dates
      addenda.value = data.addenda
      if (data.report && !addendum.value) {
        addendum.value = keptAddendum(userId, data.report.id)
        // Mesmo identificador do envio que ficou: se ele já entrou, o servidor o reconhece.
        if (addendum.value) addendumId.value = keptAddendumId(userId, data.report.id) || addendumId.value
      }
      const source = data.suggestedFrom
      suggestedFrom.value = source && Date.parse(selected) - Date.parse(source) === 86_400_000 ? source : null
      const row = data.report
      // "Tentar de novo" com edição aberta, foto sendo preparada ou gravação em curso: atualiza o resto da tela e deixa o formulário como está.
      if (keep && (dirty.value || busy.value || capturing.value)) {
        if (requireFresh) refreshRequired.value = false
        // Só a resposta do servidor diz se mudou; a revisão que este aparelho mesmo enviou não conta.
        if (!day.fromCache) changedOnServer.value = (dirty.value || !!capturing.value) && !busy.value && !!row
          && ![form.value, confirmed].some((own) => own?.id === row.id && own.revision === row.revision)
        return true
      }
      changedOnServer.value = false
      const workforce = row || suggestedFrom.value ? data.workforce : []
      // Dados em cache de antes dos equipamentos não trazem a lista.
      const equipment = row || suggestedFrom.value ? data.equipment ?? [] : []
      suggestedWorkforce.value = !row && !!suggestedFrom.value && workforce.length > 0
      suggestedEquipment.value = !row && !!suggestedFrom.value && equipment.length > 0
      form.value = {
        id: row?.id ?? uuidv7(), revision: row?.revision ?? 0,
        morning: row?.weather_morning ?? null, afternoon: row?.weather_afternoon ?? null,
        workableMorning: row?.workable_morning ?? null, workableAfternoon: row?.workable_afternoon ?? null,
        morningNote: row?.morning_note ?? '', afternoonNote: row?.afternoon_note ?? '', noActivity: row?.no_activity ?? false,
        workforce: workforce.map((entry) => ({ ...entry, id: row ? entry.id : uuidv7() })),
        equipment: equipment.map((entry) => ({ ...entry, id: row ? entry.id : uuidv7() })),
        // Dados em cache de antes dos serviços e das fotos não trazem as listas.
        services: row ? (data.services ?? []).map((entry) => ({ ...entry })) : [],
        photos: row ? [...(data.photos ?? [])] : [],
        materialsNote: row?.materials_note ?? '', visitsNote: row?.visits_note ?? '',
        occurrencesNote: row?.occurrences_note ?? '', pendingNote: row?.pending_note ?? '', nextDayPlan: row?.next_day_plan ?? '',
      }
      sidesKnown.value = row ? !!(data.services && data.photos) : true
      const apply = (local: DraftInput) => {
        applyDraft(local)
        if (local.services && local.photos) sidesKnown.value = true
        else if (!row && local.revision > 0) sidesKnown.value = false
      }
      if (!closed && day.fromCache && confirmed && (!row || (row.id === confirmed.id && row.revision < confirmed.revision))) apply(confirmed)
      if (!closed && queued && (!confirmed || confirmed.id !== queued.id || confirmed.revision <= queued.revision)) apply(queued)
      loadedSides = form.value.services.length > 0 || form.value.photos.length > 0
      saved.value = JSON.stringify(form.value)
      if (requireFresh) {
        refreshRequired.value = false
        if (awaitedWrite) notice.value = awaitedWrite.message
        awaitedWrite = null
      }
      return true
    }
    return await show(keepEdits)
  } catch (err) {
    if (request === loadRequest) {
      if (refreshRequired.value) {
        error.value = classifyFailure(err) === 'network' ? OFFLINE_AFTER_WRITE
          : 'A gravação foi confirmada. Atualize o RDO antes de continuar.'
      }
      else {
        error.value = errorMessage(err)
        if (classifyFailure(err) !== 'network' && !keepsTyped(err)) {
          project.value = null
          report.value = null
          fromCache.value = false
          cacheSource.value = null
        }
      }
    }
    return false
  }
  finally { if (request === loadRequest) loading.value = false }
}

function openDay(value: string) {
  project.value = null
  report.value = null
  refreshRequired.value = false
  awaitedWrite = null
  serviceOptions.value = []
  optionsKnown.value = false
  resetAddendum()
  recovering.value = ''
  date.value = value
  dateInput.value = value
  notice.value = ''
  queuedNotice.value = false
  return load()
}

function chooseDay(value: string) {
  if (!value || value === date.value || value > today() || busy.value || capturing.value) return
  if ((dirty.value || addendum.value) && project.value
    && !window.confirm('Abrir outro dia e descartar as alterações locais?')) return
  void openDay(value)
}

/** Remove a linha e leva o foco à que ocupou o lugar dela (ou à anterior, ou ao botão de adicionar): o botão tocado sai da tela. */
async function removeRow(kind: 'workforce' | 'equipment', index: number) {
  form.value[kind].splice(index, 1)
  await nextTick()
  const rows = document.querySelectorAll<HTMLElement>(`[data-row="${kind}"]`)
  const target = rows[Math.min(index, rows.length - 1)]?.querySelector<HTMLElement>('input') ?? document.getElementById(`rdo-add-${kind}`)
  target?.focus()
}

function addWorker() {
  if (form.value.workforce.length >= 200) return
  form.value.workforce.push({ id: uuidv7(), role_name: '', own_or_third: 'own', quantity: 1 })
}

const availableServices = computed(() =>
  serviceOptions.value.filter((option) => !form.value.services.some((entry) => entry.wbs_node_id === option.id)))

// O botão só é desabilitado (não sai da tela): se a lista chegar com a câmera aberta, a foto ainda é ligada ao RDO.
const inactive = (entry: ReportService) => optionsKnown.value && !serviceOptions.value.some((option) => option.id === entry.wbs_node_id)

function addService() {
  const option = serviceOptions.value.find((item) => item.id === pickedService.value)
  if (!option || form.value.services.length >= 100) return
  form.value.services.push({ id: uuidv7(), wbs_node_id: option.id, node_name: option.name, note: null })
  pickedService.value = ''
}

function onPhotoBusy(active: boolean) {
  capturing.value = Math.max(0, capturing.value + (active ? 1 : -1))
}

function onServicePhoto(status: CaptureStatus) {
  if (status.kind === 'error') error.value = status.text
  else notice.value = status.text
  if (status.photoId && form.value.photos.length < 100) form.value.photos.push(status.photoId)
}

function addEquipment() {
  if (form.value.equipment.length >= 200) return
  form.value.equipment.push({ id: uuidv7(), role_name: '', own_or_third: 'own', quantity: 1 })
}

async function refreshAfterWrite(message: string, landed: (data: Snapshot) => boolean) {
  notice.value = ''
  awaitedWrite = { message, landed }
  changedOnServer.value = false
  queuedNotice.value = false
  refreshRequired.value = true
  await load(true)
}

async function act(action: () => Promise<void>, message: string, landed: (data: Snapshot) => boolean, onConfirmed?: () => void) {
  if (!online.value || busy.value || loading.value || refreshRequired.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  queuedNotice.value = false
  try {
    const request = loadRequest
    await action()
    if (request !== loadRequest) return
    onConfirmed?.()
    await refreshAfterWrite(message, landed)
  } catch (err) { error.value = errorMessage(err) }
  finally { busy.value = false }
}

// O banco recusa acima disto (daily_report_entries_quantity_max); sem a checagem aqui, o RDO entraria na fila e só falharia
// na sincronização, quando a pessoa já saiu da tela.
const MAX_QUANTITY = 100_000
const validQuantity = (value: number) => Number.isInteger(value) && value >= 0 && value <= MAX_QUANTITY

function save() {
  if (busy.value || loading.value || refreshRequired.value || blockedByRefusal.value || !writable.value || closed.value || capturing.value) return
  if (form.value.workforce.some((entry) => !entry.role_name.trim() || !validQuantity(entry.quantity))) {
    error.value = 'Informe a função e uma quantidade inteira de 0 a 100.000 em cada linha do efetivo.'
    return
  }
  if (form.value.equipment.some((entry) => !entry.role_name.trim() || !validQuantity(entry.quantity))) {
    error.value = 'Em cada equipamento, preencha o nome e a quantidade (número inteiro, de 0 a 100.000).'
    return
  }
  return saveToQueue()
}

/** O que esta tela considera gravado: o que ela carregou ou pôs na fila. */
const screenBase = (): DraftInput =>
  ({ ...JSON.parse(saved.value) as DraftInput, orgId: props.orgId, projectId: props.projectId, date: date.value })

/** A tela pode estar atrás do que ela mesma pôs na fila e já subiu: aí grava sobre a revisão que este aparelho confirmou. */
async function revisionToSend(userId: string, current: number, base: DraftInput) {
  // Recuperando um envio recusado, a base é a que acabou de vir do servidor, com dados de outra pessoa na tela.
  return recovering.value ? current : Math.max(current, await ownRevision(userId, base))
}

function onlyNewEntries() {
  const values = form.value
  const previous = JSON.parse(saved.value) as typeof values
  return values.workforce.length > previous.workforce.length
    && JSON.stringify({ ...values, workforce: values.workforce.slice(0, previous.workforce.length) }) === saved.value
}

function currentDraft(): DraftInput {
  const values = form.value
  // Sem as listas o servidor preserva o que já tem; vazias sem nada antes também não precisam ir.
  const sides = sidesKnown.value && (loadedSides || values.services.length > 0 || values.photos.length > 0)
  return { ...values, orgId: props.orgId, projectId: props.projectId, date: date.value,
    morningNote: values.workableMorning === false ? values.morningNote : '',
    afternoonNote: values.workableAfternoon === false ? values.afternoonNote : '',
    workforce: values.workforce.map((entry) => ({ ...entry })),
    equipment: values.equipment.map((entry) => ({ ...entry })),
    services: sides ? values.services.map((entry) => ({ ...entry, note: entry.note?.trim() || null })) : undefined,
    photos: sides ? [...values.photos] : undefined,
  }
}

// Troca de conta obrigatória: a edição ainda fora da fila é guardada sob o dono desta tela (nunca de quem entrou),
// e o aviso do navegador não pode cancelar o reload.
// Fixa o dono no primeiro usuário disponível (a tela pode montar antes da hidratação), nunca durante a troca.
let ownerId: string | null = null
watch(() => session.user?.id, (uid) => { if (!ownerId && uid && !switching.value) ownerId = uid }, { immediate: true })
// O limite de 100.000 vale só ao salvar (validQuantity): na troca de conta a linha com valor acima dele não pode sumir do rascunho guardado.
const completeEntry = (entry: { role_name: string; quantity: number }) => !!entry.role_name.trim() && Number.isInteger(entry.quantity) && entry.quantity >= 0
const stopTransitionHook = onIdentityTransition(async () => {
  // Campo vazio não apaga: outra aba pode ter guardado o texto; descartar de propósito é resetAddendum.
  if (ownerId && report.value && addendum.value.trim()) keepAddendum(ownerId, report.value.id, addendum.value, addendumId.value)
  if (!ownerId || !dirty.value || !project.value || !writable.value || closed.value || blockedByRefusal.value || refreshRequired.value) return
  // Linhas incompletas ficam de fora; o resto do rascunho é preservado.
  const draft = currentDraft()
  draft.workforce = draft.workforce.filter(completeEntry)
  draft.equipment = draft.equipment?.filter(completeEntry)
  // Lidos antes da espera: trocar de obra ou de conta recarrega a tela no meio dela.
  const base = screenBase()
  const onlyNew = onlyNewEntries()
  draft.revision = await revisionToSend(ownerId, draft.revision, base)
  const replaces = recovering.value
  recovering.value = ''
  const recovered = recoveredNewer.value ?? undefined
  recoveredNewer.value = null
  await persistDraftForOwner(ownerId, draft, onlyNew, replaces || undefined, base, recovered)
})

async function saveToQueue() {
  busy.value = true
  error.value = ''
  notice.value = ''
  queuedNotice.value = false
  const request = loadRequest
  try {
    const onlyNew = onlyNewEntries()
    const values = currentDraft()
    // O envio segue com o que está na tela agora, mesmo que ela troque de obra ou de conta durante a espera.
    const base = screenBase()
    const replaces = recovering.value || undefined
    if (session.user) values.revision = await revisionToSend(session.user.id, values.revision, base)
    if (request === loadRequest) form.value.revision = values.revision
    const outcome = await queueDraft(values, onlyNew, replaces, base, recoveredNewer.value ?? undefined)
    recovering.value = ''
    recoveredNewer.value = null
    if (request !== loadRequest) return
    // A fila já leva estas listas: removê-las depois, sem reabrir o RDO, precisa enviar a lista vazia.
    if (values.services) loadedSides = true
    if (outcome === 'sent') {
      await refreshAfterWrite('Rascunho salvo.', (data) =>
        data.report?.id === values.id && data.report.revision > values.revision)
    } else {
      saved.value = JSON.stringify(form.value)
      queuedNotice.value = true
    }
  } catch (err) { if (request === loadRequest) error.value = errorMessage(err) }
  finally { busy.value = false }
}

async function recoverDraft() {
  const op = failedHere.value
  const local = rejectedDraft.value
  if (!op || !local || !online.value || busy.value || loading.value || capturing.value) return
  // O texto recuperado é o da edição mais nova (se houver); ela sai da fila quando o novo rascunho for salvo.
  const newer: Recovered | null = onlyNewerQueued.value ? { ids: newerHere.value.map((entry) => entry.op_id), content: local } : null
  if (dirty.value && !window.confirm('Substituir o que está digitado na tela pelos dados locais? Para ficar com o que está na tela, cancele, descarte os dados locais e salve.')) return
  busy.value = true
  const request = loadRequest + 1
  try {
    // A recuperação não serve com a cópia: em rede lenta, espera o servidor em vez de desistir no tempo-limite da tela.
    const loaded = await load(true, false, false, BACKGROUND_READ_LIMIT_MS)
    // Durante a espera, outra aba pode ter descartado ou recuperado este envio: o rascunho antigo não volta.
    if (!loaded || closed.value || !writable.value || (queuedHere.value && !onlyNewerQueued.value)
      || failedHere.value?.op_id !== op.op_id) return
    // Com edição encadeada pendente, a leitura mostra o texto pendente (revisão antiga); a revisão certa é a do servidor.
    const theirs = newer && report.value ? { ...form.value, revision: report.value.revision } : form.value
    applyDraft(local, theirs)
    // Outra gravação desde a base do rascunho: o que ela acrescentou em serviços e fotos fica; nos demais, vale o aparelho.
    let message = 'Revise os dados recuperados antes de salvar o rascunho.'
    if (theirs.revision > local.revision) {
      const { services, photos } = form.value
      services.push(...theirs.services.filter((entry) => !services.some((mine) => mine.wbs_node_id === entry.wbs_node_id)))
      photos.push(...theirs.photos.filter((id) => !photos.includes(id)))
      message = 'Outra pessoa salvou este RDO. Serviços e fotos dela foram mantidos; revise os demais campos, que estão como neste aparelho.'
        + (Math.max(services.length, photos.length) > 100 ? ' Há mais de 100 serviços ou fotos: remova o excesso antes de salvar.' : '')
    }
    if (request !== loadRequest) return
    recovering.value = op.op_id
    recoveredNewer.value = newer
    notice.value = message
  } catch (err) { if (request === loadRequest) error.value = errorMessage(err) }
  finally { busy.value = false }
}

async function discardDraft() {
  if (failedHere.value && window.confirm(discardQuestion(newerHere.value.length > 0))) {
    await discard(failedHere.value.op_id)
  }
}

const closedTitle = ref<HTMLElement>()

async function close() {
  const current = report.value
  if (!current || dirty.value || queuedHere.value || failedHere.value || capturing.value
    || !window.confirm(`Fechar o RDO? ${closureNotice}\n\nCorreções posteriores serão registradas por adendo.`)) return
  await act(() => closeReport(current.id, current.revision), 'RDO fechado.', (data) =>
    data.report?.id === current.id && data.report.status === 'closed')
  // O botão Fechar RDO some com o sucesso: o foco vai para o título do que apareceu no lugar.
  if (closed.value) { await nextTick(); closedTitle.value?.focus() }
}

function append() {
  const id = report.value?.id
  const text = addendum.value.trim()
  if (!id || !text) return
  const entry = addendumId.value
  const { orgId, projectId } = props
  const day = date.value
  const request = loadRequest
  return act(async () => {
    try {
      await addAddendum(id, entry, text)
    } catch (err) {
      if (classifyFailure(err) === 'network') throw err
      // A recusa pode ser do envio anterior, que entrou sem a resposta chegar: adendo não se apaga, então relê antes.
      const fresh = await readReport(orgId, projectId, day).catch(() => null)
      // A tela já é de outra obra, dia ou conta: nada daqui entra nela.
      if (request !== loadRequest) return
      if (!fresh?.addenda.some((item) => item.id === entry)) throw err
      addenda.value = fresh.addenda
      addendumId.value = uuidv7()
      throw new Error('O texto anterior já foi registrado e está na lista. O digitado continua aqui: deixe só o complemento e registre de novo.', { cause: err })
    }
  }, 'Adendo registrado.', (data) => data.addenda.some((item) => item.id === entry), resetAddendum)
}

function requestedDay() {
  const value = route.query.date
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
    && value <= today() ? value : today()
}

watch([() => props.orgId, () => props.projectId, () => session.user?.id],
  () => openDay(requestedDay()), { immediate: true })
watch(() => route.query.date, () => { if (route.query.date) chooseDay(requestedDay()) })
watch([online, () => syncState.sentCount, failedHere], () => {
  if (blockedByRefusal.value) notice.value = ''
  // Com releitura pendente, a edição está travada e o que está no formulário já foi gravado: reler não perde nada.
  // Durante a captura a releitura apagaria o vínculo da foto que está sendo preparada.
  if (online.value && (!dirty.value || refreshRequired.value) && !reviewing.value && !busy.value && !capturing.value) {
    // Com a câmera já aberta, a foto pode ficar pronta durante a releitura: o formulário com edição não é trocado.
    void load(refreshRequired.value, false, !refreshRequired.value)
  }
})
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
      title="Relatório Diário de Obra"
      :cells="project ? [{ label: 'Obra', value: project.name }, { label: 'Data', value: displayDay(date) }] : []"
    />
    <p
      v-if="error"
      class="error action-result"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="project && cacheSource === 'sem-copia'"
      class="warning"
      role="status"
    >
      Este dia não está salvo neste aparelho. Escolha outro dia ou conecte-se e entre de novo para carregar.
    </p>
    <p
      v-else-if="fromCache && project"
      class="warning"
      role="status"
    >
      <template v-if="cacheSource === 'dia'">
        O servidor ainda não respondeu. Mostrando o RDO salvo no aparelho{{ cachedAt ? ` em ${formatDateTime(cachedAt)}` : '' }}; pode estar
        desatualizado.
      </template>
      <template v-else-if="cacheSource === 'dia-ausente'">
        O servidor ainda não respondeu. Este dia não está salvo no aparelho: o formulário começa vazio.
      </template>
      <template v-else>
        O servidor ainda não respondeu. Os dados da obra vêm do aparelho{{ cachedAt ? ` (salvos em ${formatDateTime(cachedAt)})` : '' }}.
      </template>
      O que você registrar fica no aparelho e é enviado quando o servidor responder.
      <button
        type="button"
        class="button-secondary"
        :disabled="readOnlyOffline || loading || busy"
        @click="load(false, true, true)"
      >
        Tentar de novo
      </button>
    </p>
    <p
      v-if="changedOnServer && project"
      class="warning"
      role="status"
    >
      O RDO deste dia mudou no servidor depois que você começou a editar. O que você digitou foi mantido; confira antes de salvar.
    </p>
    <button
      v-if="error && !loading && (!project || refreshRequired)"
      type="button"
      class="button-secondary"
      @click="load(refreshRequired, true)"
    >
      Tentar carregar novamente
    </button>
    <div
      role="status"
      :class="{ 'action-result': notice }"
    >
      <p v-if="notice">
        {{ notice }}
      </p>
    </div>
    <p
      role="status"
      aria-live="polite"
    >
      <template v-if="queuedNotice && queuedHere">
        {{ QUEUED_NOTICE }}
      </template>
    </p>
    <p
      v-if="loading"
      role="status"
    >
      Carregando RDO…
    </p>
    <template v-if="project">
      <LazyRdoPdfExport
        v-if="canManage && writable"
        :key="`${orgId}/${projectId}`"
        :org-id="orgId"
        :project-id="projectId"
        :date="date"
        :online="online"
      />
      <form @submit.prevent="chooseDay(dateInput)">
        <label>Data do RDO <input
          v-model="dateInput"
          type="date"
          lang="pt-BR"
          :max="today()"
          required
        ></label>
        <button
          class="button-secondary"
          :disabled="busy || capturing > 0"
        >
          Abrir dia
        </button>
      </form>
      <p v-if="date < today()">
        Registro de data anterior.
      </p>
      <ul
        v-if="reportDates.length"
        class="list list-spaced"
        aria-label="RDOs recentes"
      >
        <li
          v-for="item in reportDates"
          :key="item.report_date"
        >
          <span class="row-main">{{ displayDay(item.report_date) }} · {{ item.status === 'closed' ? 'Fechado' : 'Rascunho' }}</span>
          <button
            type="button"
            class="button-secondary"
            :disabled="busy || item.report_date === date"
            :aria-label="`Abrir RDO de ${displayDay(item.report_date)}`"
            @click="chooseDay(item.report_date)"
          >
            Abrir
          </button>
        </li>
      </ul>

      <div role="status">
        <p
          v-if="!online"
          class="warning"
        >
          Você pode salvar o rascunho neste aparelho. Fechar e registrar adendos exigem conexão.
        </p>
      </div>
      <p
        v-if="queuedHere"
        role="status"
      >
        Alterações do RDO aguardam envio.
      </p>
      <p
        v-if="failedHere && !reviewing"
        class="error"
        role="alert"
      >
        {{ failedHere.last_error }}
      </p>
      <section
        v-if="rejectedDraft && !reviewing"
        aria-label="Dados locais do envio recusado"
      >
        <h2>Dados locais do envio recusado</h2>
        <p v-if="newerHere.length">
          Abaixo está a edição mais recente guardada neste aparelho, feita depois do envio recusado.
        </p>
        <p v-if="closed">
          Copie os dados locais para encaminhar ao responsável pelo adendo.
        </p>
        <p v-if="rejectedDraft.noActivity">
          Sem atividade no dia.
        </p>
        <ul>
          <li
            v-for="shift in shifts"
            :key="shift.label"
          >
            {{ shift.label }} · {{ weatherLabel(rejectedDraft[shift.weather]) }}
            · {{ rejectedDraft[shift.workable] === null ? 'Condição não informada' : rejectedDraft[shift.workable] ? 'Praticável' : 'Impraticável' }}
            <p v-if="rejectedDraft[shift.note]">
              {{ rejectedDraft[shift.note] }}
            </p>
          </li>
          <li
            v-for="entry in rejectedDraft.workforce"
            :key="entry.id"
          >
            {{ entry.role_name }} · {{ entry.own_or_third === 'own' ? 'Própria' : 'Terceirizada' }} · {{ entry.quantity }} pessoa(s)
          </li>
          <li
            v-for="entry in rejectedDraft.equipment ?? []"
            :key="entry.id"
          >
            Equipamento: {{ entry.role_name }} · {{ entry.own_or_third === 'own' ? 'Próprio' : 'Locado ou de terceiro' }} · {{ entry.quantity }} un.
          </li>
          <template
            v-for="note in extraNotes"
            :key="note.key"
          >
            <li v-if="rejectedDraft[note.key]">
              {{ note.label }}: {{ rejectedDraft[note.key] }}
            </li>
          </template>
          <li
            v-for="entry in rejectedDraft.services ?? []"
            :key="entry.id"
          >
            Serviço: {{ entry.node_name }}{{ entry.note ? ` · ${entry.note}` : '' }}
          </li>
          <li v-if="rejectedDraft.photos?.length">
            {{ rejectedDraft.photos.length }} foto(s) do dia
          </li>
        </ul>
        <div class="actions">
          <button
            v-if="!closed && writable && (!queuedHere || onlyNewerQueued)"
            type="button"
            class="button-secondary"
            :disabled="!online || busy || loading || capturing > 0"
            @click="recoverDraft"
          >
            Recuperar para revisar
          </button>
          <button
            type="button"
            class="button-secondary"
            :disabled="readOnlyOffline || busy || loading"
            :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
            @click="discardDraft"
          >
            Descartar dados locais
          </button>
        </div>
      </section>
      <form
        v-if="cacheSource !== 'sem-copia'"
        @submit.prevent="save"
      >
        <fieldset :disabled="!writable || closed || busy || loading || refreshRequired">
          <legend>Clima e condição de trabalho</legend>
          <div
            v-for="shift in shifts"
            :key="shift.label"
          >
            <label>Clima · {{ shift.label }}
              <select v-model="form[shift.weather]">
                <option :value="null">Não informado</option>
                <option
                  v-for="(label, value) in climates"
                  :key="value"
                  :value="value"
                >{{ label }}</option>
              </select>
            </label>
            <label v-if="form[shift.workable] === false">Motivo do turno impraticável · {{ shift.label }}
              <textarea
                v-model="form[shift.note]"
                maxlength="500"
              />
              <small>Descreva a condição da obra sem identificar trabalhadores ou incluir dados de saúde.</small>
            </label>
            <label>Condição de trabalho · {{ shift.label }}
              <select v-model="form[shift.workable]">
                <option :value="null">Não informada</option>
                <option :value="true">Praticável</option>
                <option :value="false">Impraticável</option>
              </select>
            </label>
          </div>
        </fieldset>

        <fieldset :disabled="!writable || closed || busy || loading || refreshRequired">
          <legend>Efetivo</legend>
          <label class="check"><input
            v-model="form.noActivity"
            type="checkbox"
          > Sem atividade no dia</label>
          <div role="status">
            <p
              v-if="conflictingWorkforce"
              class="warning"
            >
              Remova o efetivo positivo ou desmarque Sem atividade no dia antes de fechar.
            </p>
          </div>
          <p v-if="!closed && writable">
            Informe as funções e quantidades da equipe, sem nomes de trabalhadores.
          </p>
          <p v-if="suggestedWorkforce && suggestedFrom">
            Revise o efetivo copiado do RDO de {{ displayDay(suggestedFrom) }}.
          </p>
          <div
            v-for="(entry, index) in form.workforce"
            :key="entry.id"
            data-row="workforce"
            role="group"
            :aria-label="`Efetivo, linha ${index + 1}${entry.role_name.trim() ? `: ${entry.role_name.trim()}` : ''}`"
          >
            <label>Função <input
              v-model="entry.role_name"
              maxlength="120"
              list="rdo-workforce-roles"
              required
            ></label>
            <label>Origem
              <select v-model="entry.own_or_third">
                <option value="own">Própria</option>
                <option value="third">Terceirizada</option>
              </select>
            </label>
            <label>Pessoas <input
              v-model.number="entry.quantity"
              type="number"
              min="0"
              max="100000"
              step="1"
              required
            ></label>
            <button
              v-if="!closed && writable"
              type="button"
              class="button-secondary"
              :aria-label="`Remover linha ${index + 1} do efetivo${entry.role_name.trim() ? `: ${entry.role_name.trim()}` : ''}`"
              @click="removeRow('workforce', index)"
            >
              Remover linha
            </button>
          </div>
          <datalist id="rdo-workforce-roles">
            <option value="Pedreiro" />
            <option value="Servente" />
            <option value="Carpinteiro" />
            <option value="Armador" />
            <option value="Eletricista" />
            <option value="Encanador" />
          </datalist>
          <button
            v-if="!closed && writable"
            id="rdo-add-workforce"
            type="button"
            class="button-secondary"
            :disabled="form.workforce.length >= 200"
            @click="addWorker"
          >
            Adicionar função
          </button>
        </fieldset>

        <fieldset :disabled="!writable || closed || busy || loading || refreshRequired">
          <legend>Equipamentos</legend>
          <p v-if="!closed && writable">
            Informe os equipamentos que estiveram na obra neste dia (próprios, locados ou de terceiros). Pode deixar em branco.
          </p>
          <p v-if="suggestedEquipment && suggestedFrom">
            Equipamentos copiados do RDO de {{ displayDay(suggestedFrom) }}. Confira o que está hoje na obra: remova o que saiu e ajuste as quantidades.
          </p>
          <div
            v-for="(entry, index) in form.equipment"
            :key="entry.id"
            data-row="equipment"
            role="group"
            :aria-label="`Equipamento, linha ${index + 1}${entry.role_name.trim() ? `: ${entry.role_name.trim()}` : ''}`"
          >
            <label>Equipamento <input
              v-model="entry.role_name"
              maxlength="120"
              list="rdo-equipment-names"
              required
            ></label>
            <label>Origem
              <select v-model="entry.own_or_third">
                <option value="own">Próprio</option>
                <option value="third">Locado ou de terceiro</option>
              </select>
            </label>
            <label>Quantidade (unidades) <input
              v-model.number="entry.quantity"
              type="number"
              min="0"
              max="100000"
              step="1"
              required
            ></label>
            <button
              v-if="!closed && writable"
              type="button"
              class="button-secondary"
              :aria-label="`Remover equipamento ${index + 1}${entry.role_name.trim() ? `: ${entry.role_name.trim()}` : ''}`"
              @click="removeRow('equipment', index)"
            >
              Remover equipamento
            </button>
          </div>
          <datalist id="rdo-equipment-names">
            <option value="Betoneira" />
            <option value="Retroescavadeira" />
            <option value="Andaime" />
            <option value="Caminhão" />
            <option value="Compactador" />
            <option value="Gerador" />
          </datalist>
          <button
            v-if="!closed && writable"
            id="rdo-add-equipment"
            type="button"
            class="button-secondary"
            :disabled="form.equipment.length >= 200"
            @click="addEquipment"
          >
            Adicionar equipamento
          </button>
        </fieldset>

        <fieldset :disabled="!writable || closed || busy || loading || refreshRequired || !sidesKnown">
          <legend>Serviços executados e fotos do dia</legend>
          <div role="status">
            <p
              v-if="!sidesKnown"
              class="warning"
            >
              Serviços e fotos deste RDO não estão neste aparelho. Abra com internet para vê-los e alterá-los; o que está no servidor é preservado.
            </p>
          </div>
          <p v-if="!closed && writable">
            Opcional: escolha os serviços da EAP trabalhados neste dia e tire as fotos pela linha do serviço. A foto fica no aparelho até a internet voltar.
          </p>
          <div
            v-for="(entry, index) in form.services"
            :key="entry.id"
          >
            <strong>{{ entry.node_name }}</strong>
            <label>Observação do serviço <input
              v-model="entry.note"
              maxlength="500"
              placeholder="Ex.: 3º pavimento, armação e fôrma da laje"
            ></label>
            <PhotoButton
              v-if="!closed && writable && canPhoto"
              :disabled="inactive(entry) || form.photos.length + capturing >= 100"
              :org-id="orgId"
              :project-id="projectId"
              :node-id="entry.wbs_node_id"
              :node-name="entry.node_name"
              :description="entry.node_name"
              @busy="onPhotoBusy"
              @status="onServicePhoto"
            />
            <p v-if="!closed && writable && (!canPhoto || inactive(entry))">
              Foto indisponível neste serviço: {{ canPhoto ? 'ele não está ativo na EAP.' : 'sem permissão para atualizar serviços nesta obra.' }}
            </p>
            <button
              v-if="!closed && writable"
              type="button"
              class="button-secondary"
              :disabled="capturing > 0"
              :aria-label="`Remover serviço ${entry.node_name}`"
              @click="form.services.splice(index, 1)"
            >
              Remover serviço
            </button>
          </div>
          <div v-if="!closed && writable && availableServices.length">
            <label>Serviço da EAP
              <select v-model="pickedService">
                <option value="">Escolha um serviço</option>
                <option
                  v-for="option in availableServices"
                  :key="option.id"
                  :value="option.id"
                >{{ option.name }}</option>
              </select>
            </label>
            <button
              type="button"
              class="button-secondary"
              :disabled="!pickedService || form.services.length >= 100"
              @click="addService"
            >
              Adicionar serviço
            </button>
          </div>
          <div role="status">
            <p
              v-if="form.noActivity && form.services.length"
              class="warning"
            >
              O RDO está marcado como "Sem atividade no dia", mas há serviços informados. Confira antes de fechar.
            </p>
          </div>
          <p
            v-for="refused in refusedPhotos"
            :key="refused.number"
            class="error"
            role="alert"
          >
            A foto {{ refused.number }} foi recusada: {{ refused.reason }}. Desvincule-a para fechar o RDO.
          </p>
          <ul v-if="form.photos.length && !closed && writable">
            <li
              v-for="(photoId, index) in form.photos"
              :key="photoId"
            >
              Foto {{ index + 1 }}
              <button
                type="button"
                class="button-secondary"
                :aria-label="`Desvincular a foto ${index + 1} do RDO`"
                @click="form.photos.splice(index, 1)"
              >
                Desvincular
              </button>
            </li>
          </ul>
          <p data-testid="rdo-fotos">
            {{ form.photos.length }} foto(s) do dia ligadas a este RDO.
            <template v-if="dirty && form.photos.length">
              Salve o rascunho para vincular.
            </template>
          </p>
        </fieldset>

        <fieldset :disabled="!writable || closed || busy || loading || refreshRequired">
          <legend>Outras anotações</legend>
          <p v-if="!closed && writable">
            Campos opcionais. Não escreva nomes de trabalhadores, CPF nem dados de saúde ou de acidentes.
          </p>
          <label
            v-for="note in extraNotes"
            :key="note.key"
          >{{ note.label }}
            <textarea
              v-model="form[note.key]"
              :placeholder="note.hint"
              maxlength="2000"
            />
          </label>
        </fieldset>

        <div
          v-if="!closed && writable"
          class="actions"
        >
          <button
            :disabled="readOnlyOffline || busy || loading || refreshRequired || blockedByRefusal || capturing > 0"
            :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
          >
            Salvar rascunho
          </button>
          <button
            v-if="report && canManage"
            type="button"
            class="button-secondary"
            :disabled="readOnlyOffline || busy || loading || refreshRequired || !online || dirty || queuedHere || !!failedHere || capturing > 0"
            :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
            @click="close"
          >
            Fechar RDO
          </button>
        </div>
        <template v-if="report && canManage && writable && !closed">
          <p>{{ closureNotice }}</p>
          <p v-if="dirty">
            Salve as alterações do rascunho antes de fechar.
          </p>
        </template>
      </form>

      <section v-if="closed && report">
        <h2
          ref="closedTitle"
          tabindex="-1"
        >
          RDO fechado
        </h2>
        <p>Fechado por {{ report.closed_by_name ?? 'usuário autenticado' }} em {{ formatDateTime(report.closed_at) }}.</p>
        <p>{{ closureNotice }}</p>
        <p>SHA-256 <code style="overflow-wrap: anywhere">{{ report.content_hash }}</code></p>
        <h2>Adendos</h2>
        <ul
          v-if="addenda.length"
          class="list"
        >
          <li
            v-for="item in addenda"
            :key="item.id"
          >
            <div class="row-main">
              <p>{{ item.text }}</p>
              <span class="row-meta">{{ item.author_name ?? 'Usuário autenticado' }} · {{ formatDateTime(item.created_at) }}</span>
              <p>SHA-256 <code style="overflow-wrap: anywhere">{{ item.content_hash }}</code></p>
            </div>
          </li>
        </ul>
        <form
          v-if="canManage && writable"
          @submit.prevent="append"
        >
          <p>Descreva a correção sem incluir nomes de trabalhadores, dados de saúde ou relatos identificáveis de acidentes.</p>
          <p>O adendo registra uma assinatura eletrônica simples com autoria, data e hora do servidor e hash SHA-256.</p>
          <label>Texto do adendo <textarea
            v-model="addendum"
            :disabled="readOnlyOffline || busy || loading || refreshRequired"
            :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
            maxlength="4000"
            required
          /></label>
          <button
            :disabled="readOnlyOffline || busy || loading || refreshRequired || !online"
            :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
          >
            Registrar adendo
          </button>
        </form>
      </section>
    </template>
  </main>
</template>
