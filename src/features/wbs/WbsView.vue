<script setup lang="ts">
import { readOnlyOffline } from '@/features/offline/readOnlyMode'
import { computed, nextTick, onScopeDispose, ref, toRef, watch, type Ref } from 'vue'
import { useRoute } from 'vue-router'
import { supabase } from '@/services/supabase'
import { errorMessage } from '@/shared/lib/errors'
import { trackUnsavedEdits, trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import { formatDate, formatDateTime } from '@/shared/lib/format'
import { workspaceAccess } from '@/features/projects/access'
import ConfirmDialog from '@/shared/ui/ConfirmDialog.vue'
import PageStamp from '@/shared/ui/PageStamp.vue'
import WbsTemplates from './WbsTemplates.vue'
import { useSessionStore } from '@/features/auth/session'
import { BACKGROUND_READ_LIMIT_MS, cachedRead, type Cached } from '@/features/offline/cache'
import { allPreferRefusal, classifyFailure } from '@/features/offline/errors'
import { submit, syncState, type SubmitResult } from '@/features/offline/sync'
import { useOutbox } from '@/features/offline/useOutbox'
import { PROGRESS_OP, STATUS_OP, withPending, type StatusPayload } from './offline'
import PhotoButton from '@/features/photos/PhotoButton.vue'
import ServicePhotos from '@/features/photos/ServicePhotos.vue'
import type { CaptureStatus } from '@/features/photos/useCapture'
import { formatProgress, validateProgressChange } from './progress'
import { buildTree, flatten, inactiveChain, orderedSiblings, subtreeIds } from './tree'
import { weightSummary } from './rules'
import { latestOnly } from './latest'
import {
  finishConfirmation, finishLabel, parseDecimal, QUEUED_MESSAGE, queueLabel, serviceStatus, statusMessage,
  validatedWithoutClientPhoto,
} from './labels'
import {
  convertToGroup, createNode, duplicateSubtree, getProgress, listNodesWithClientPhoto, listSnapshots, listWbs, publishSnapshot,
  setPlannedQuantity, setRequiresInspection, setWeight, takeSnapshot, updateNode,
  type LiveProgress, type OpStatus, type ProgressUpdate, type WbsRow,
} from './api'

const props = defineProps<{ orgId: string; projectId: string }>()
const route = useRoute()

const qualityLabels: Record<string, string> = {
  not_applicable: '', awaiting_inspection: 'Aguardando inspeção', approved: 'Inspeção aprovada', rejected: 'Reprovado',
  in_correction: 'Em correção', awaiting_reinspection: 'Aguardando reinspeção',
}
const methodLabels = { percent: 'Percentual', quantity: 'Quantidade', milestones: 'Marcos' } as const

const projectName = ref('')
const nodes = ref<WbsRow[]>([])
const clientPhotoNodes = ref<Set<string> | null>(null)
// A consulta do lembrete roda em segundo plano: cada uma ganha um número, e só a mais recente escreve.
const clientPhotoFailed = ref(false)
const clientPhotoGuard = latestOnly()
const snapshotGuard = latestOnly()
const validatedWithoutPhotoCount = computed(() =>
  nodes.value.filter((n) => validatedWithoutClientPhoto(n, clientPhotoNodes.value)).length)
const progress = ref<LiveProgress>({ project: { physical: null, validated: null, weightsDefaulted: false }, byNode: new Map() })
const snapshots = ref<Awaited<ReturnType<typeof listSnapshots>>>([])
const manage = ref(false)
const canUpdate = ref(false)
const canPublish = ref(false)
const projectClosed = ref(false)
// Progresso e status vão pela fila do aparelho (ADR-0003): o op_id da fila é o identificador idempotente do envio.
const session = useSessionStore()
const { byTarget } = useOutbox(computed(() => session.user?.id))
// Serviços com envio guardado em erro: anunciados numa região viva (o selo da linha muda sem aviso para leitor de tela).
// O número de tentativas entra no texto: uma nova falha no mesmo serviço muda o aviso e é anunciada de novo.
const sendFailures = computed(() => nodes.value.flatMap((n) => {
  const failed = (byTarget.value.get(n.id) ?? []).filter((o) => o.status === 'error')
  const attempts = failed.reduce((sum, o) => sum + o.attempts, 0)
  return failed.length ? [`${n.name} (${attempts} ${attempts === 1 ? 'tentativa' : 'tentativas'})`] : []
}))
// Sem rede: a tela mostra a última versão salva no aparelho, com a data. Origem de cada leitura (permissões e árvore):
// basta uma ter vindo do aparelho para o aviso aparecer, com a data mais antiga das duas.
const accessCachedAt = ref<string | null>(null)
const treeCachedAt = ref<string | null>(null)
const cachedAt = computed(() => [accessCachedAt.value, treeCachedAt.value].filter((v): v is string => !!v).sort()[0] ?? null)
// Sem rede (ou mostrando a cópia do aparelho): só progresso, status e foto de serviço seguem pela fila.
// O resto da EAP (peso, planejado, inspeção, estrutura, visibilidade, fotografia de progresso) precisa do servidor.
const online = ref(typeof navigator === 'undefined' || navigator.onLine)
const offline = computed(() => !!cachedAt.value || !online.value)
const NEEDS_NETWORK = 'Precisa de internet. Progresso, status e fotos de serviço continuam sendo salvos no aparelho.'
function photoStatus(s: CaptureStatus) {
  error.value = s.kind === 'error' ? s.text : ''
  notice.value = s.kind === 'notice' ? s.text : ''
}
let loadRequest = 0
// Leituras da carga atual: canceladas quando outra carga começa, a conta muda ou a tela sai.
let reads = new AbortController()
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const selectedId = ref<string | null>(null)
// O aviso fica até a próxima ação ou até a pessoa fechar (WCAG 2.2.1: nada some sozinho).

// Participação "% do nível" só entre itens que entram no cálculo do banco (grupo sem filho contado fica de fora).
const rows = computed(() => flatten(buildTree(nodes.value, (n) => progress.value.byNode.get(n.id)?.physical !== null)))
// Item escolhido já com os envios pendentes aplicados (percentual e status provisórios do aparelho).
const selected = computed(() => {
  const n = nodes.value.find((x) => x.id === selectedId.value)
  return n ? withPending(n, byTarget.value.get(n.id)) : null
})
const groups = computed(() => nodes.value.filter((n) => n.kind === 'group'))
// Item inativo ou dentro de grupo inativo: fora do cálculo e sem lançamentos (o banco recusa).
const inactive = computed(() => inactiveChain(nodes.value))
const selectedInactive = computed(() => !!selected.value && inactive.value.has(selected.value.id))
// Cancelado ou N/A: o banco recusa mudar o planejado e a exigência de inspeção ("Desfaça o status antes").
const selectedSetAside = computed(() => selected.value?.op_status === 'cancelled' || selected.value?.op_status === 'not_applicable')
const moveTargets = computed(() => {
  const n = selected.value
  if (!n) return []
  const blocked = subtreeIds(nodes.value, n.id)
  return groups.value.filter((g) => !blocked.has(g.id))
})

const newNode = ref({ name: '', kind: 'service' as 'group' | 'service', parentId: '', method: 'percent' as keyof typeof methodLabels,
  unit: '', plannedQty: '', weight: '1', requiresInspection: false, visibleToClient: false })
const progressForm = ref({ value: '', justification: '' })
const statusReason = ref('')
const weightForm = ref({ value: '', reason: '' })
const planForm = ref({ planned: '', reason: '' })
const justification = toRef(progressForm.value, 'justification')
const weightReason = toRef(weightForm.value, 'reason')
const planReason = toRef(planForm.value, 'reason')
const editForm = ref({ name: '', parentId: '' })

/** Tira da tela tudo o que veio do servidor ou do aparelho (permissão recusada, outra conta). */
function clearState() {
  // Tela limpa (obra nova, outra conta, recusa): o link volta a abrir o item na próxima leitura que o achar.
  followedLink = ''
  projectName.value = ''
  nodes.value = []
  snapshots.value = []
  clientPhotoNodes.value = null
  selectedId.value = null
  accessCachedAt.value = treeCachedAt.value = null
  manage.value = canUpdate.value = canPublish.value = false
}
/** Recusa do servidor (401/403) que chega depois de a tela usar a cópia: sai do dado guardado e mostra o erro. */
function lateRefusal(request: number) {
  return (err: unknown) => {
    if (request !== loadRequest) return
    // Encerra a carga: a outra leitura dela, se chegar depois, não traz de volta a cópia recusada.
    loadRequest++
    loading.value = false
    clearState()
    error.value = errorMessage(err)
  }
}
/**
 * force: ignora o "sem rede" do navegador (que às vezes erra: VPN, WebView) e tenta o servidor ("Tentar de novo").
 * No "Tentar de novo" (e na volta da rede, keep) a cópia continua na tela até a resposta nova chegar; recusa do
 * servidor tira tudo.
 */
async function load(force = false, keep = force) {
  const request = ++loadRequest
  reads.abort()
  reads = new AbortController()
  loading.value = true
  error.value = ''
  if (!keep) clearState()
  try {
    const userId = session.user?.id ?? null
    // PERF-04: a árvore é pedida junto com as permissões, não depois (uma volta de rede a menos no 4G da obra).
    // Sem permissão, a RLS devolve a árvore vazia e ela é descartada.
    const tree = readTree(force, request)
    tree.catch(() => undefined)
    const access = await cachedRead(`wbs-access:${props.orgId}:${props.projectId}`, userId, fetchAccess, undefined, undefined,
      { force, signal: reads.signal, onLateRefusal: lateRefusal(request), onLateValue: () => {
        if (request !== loadRequest) return
        applyAccess(access)
        if (projectName.value) showLate(request, tree)
        else clearState()
      } })
    if (request !== loadRequest) return
    applyAccess(access)
    if (projectName.value) await refresh(request, tree)
    else nodes.value = []
    if (request === loadRequest) followLink()
  } catch (err) {
    if (request !== loadRequest) return
    // Recusa (401/403, permissão revogada): nada do que estava na tela continua. Falha de rede no "Tentar de novo"
    // sem cópia: mantém o que já estava aparecendo.
    if (classifyFailure(err) !== 'network' || !keep) clearState()
    error.value = errorMessage(err)
  }
  finally { if (request === loadRequest) loading.value = false }
}
// Link direto para o serviço (?servico=<id>): abre o item uma vez por link e por obra, na primeira leitura que o acha.
// Releitura de fundo (fila enviada, rede de volta) não troca o item aberto nem reabre o que a pessoa fechou.
let followedLink = ''
function followLink() {
  const id = route.query.servico
  if (typeof id !== 'string' || id === followedLink) return
  const linked = nodes.value.find((n) => n.id === id)
  if (!linked) return
  // Achado conta como seguido mesmo se a pessoa recusar a troca no confirm: a pergunta não volta sozinha.
  followedLink = id
  if (selectedId.value !== linked.id) select(linked)
}
function applyAccess({ value: a, fromCache, savedAt }: Cached<Awaited<ReturnType<typeof fetchAccess>>>) {
  accessCachedAt.value = fromCache ? savedAt : null
  // Obra arquivada ou cancelada: só leitura (o banco recusa qualquer escrita).
  projectClosed.value = a.found && !a.open
  manage.value = a.edit && a.open
  canUpdate.value = a.update && a.open
  canPublish.value = a.publish && a.open
  projectName.value = a.name
}
/** Resposta que chegou depois de a tela usar a cópia: mostra o valor novo e tira o aviso de "sem conexão". */
function showLate(request: number, tree: ReturnType<typeof readTree>) {
  if (request !== loadRequest || !projectName.value) return
  refresh(request, tree).then(() => {
    // Campos que a pessoa não mexeu acompanham o valor novo.
    if (request === loadRequest && selected.value) syncValues(selected.value)
    if (request === loadRequest) followLink()
  }, (err: unknown) => { if (classifyFailure(err) !== 'network') lateRefusal(request)(err) })
}
async function fetchAccess(signal: AbortSignal) {
  // Tudo numa volta só (PERF-04): o vínculo com a obra vai junto, mesmo que só conte para o colaborador. O id vem da
  // sessão do aparelho; a RLS decide o que cada consulta devolve. Recusa de uma vence a falha de rede de outra.
  const userId = session.user?.id ?? null
  const [access, project, link] = await allPreferRefusal([
    workspaceAccess(props.orgId, signal),
    // Sem nova tentativa automática: o cache do aparelho é o plano B (ADR-0003, OFFLINE-02).
    supabase.from('projects').select('name, status, archived_at').eq('organization_id', props.orgId)
      .eq('id', props.projectId).retry(false).abortSignal(signal).maybeSingle()
      .then((r) => { if (r.error) throw r.error; return r }),
    userId ? supabase.from('project_members').select('can_update_services, can_publish')
      .eq('organization_id', props.orgId).eq('project_id', props.projectId).eq('profile_id', userId)
      .is('archived_at', null).retry(false).abortSignal(signal).maybeSingle()
      .then((r) => { if (r.error) throw r.error; return r }) : Promise.resolve(null),
  ])
  const open = !!project.data && !project.data.archived_at && !['archived', 'cancelled'].includes(project.data.status)
  let update = access.edit
  let publish = access.edit
  if (!access.edit && access.staff) {
    update = !!link?.data?.can_update_services
    publish = !!link?.data?.can_publish
  }
  return { found: !!project.data, open, edit: access.edit, update, publish, name: project.data?.name ?? '' }
}
function readTree(force = false, request = loadRequest, timeoutMs?: number): Promise<Cached<[WbsRow[], LiveProgress]>> {
  const tree = cachedRead(`wbs-tree:${props.orgId}:${props.projectId}`, session.user?.id ?? null,
    (signal) => allPreferRefusal([listWbs(props.orgId, props.projectId, signal), getProgress(props.orgId, props.projectId, signal)]),
    ([list, live]) => ({ list, project: live.project, byNode: [...live.byNode] }),
    (v) => {
      const c = v as { list: WbsRow[]; project: LiveProgress['project']; byNode: [string, LiveProgress['project']][] }
      return [c.list, { project: c.project, byNode: new Map(c.byNode) }] as [WbsRow[], LiveProgress]
    }, { force, timeoutMs, signal: reads.signal, onLateRefusal: lateRefusal(request), onLateValue: () => showLate(request, tree) })
  return tree
}
async function refresh(request = loadRequest, pending = readTree(false, request)) {
  const tree = await pending
  if (request !== loadRequest) return
  const [list, live] = tree.value
  treeCachedAt.value = tree.fromCache ? tree.savedAt : null
  // A árvore (e o botão Foto) aparece já, sem esperar o lembrete de foto ao cliente (PERF-04: mais uma volta de rede
  // no 4G lento). O lembrete chega depois, em segundo plano; quem chama refresh não espera por ele.
  nodes.value = list
  progress.value = live
  // Lembrete é só informativo: sem rede ou com falha na consulta, simplesmente não aparece.
  if (tree.fromCache) { clientPhotoGuard.invalidate(); clientPhotoNodes.value = null; clientPhotoFailed.value = false }
  else void checkClientPhotos(request)
  // Cópias de prancha não ficam no aparelho: sem rede, a lista some em vez de mostrar dado velho.
  const latestShots = snapshotGuard.start()
  const shots = !tree.fromCache && (manage.value || canPublish.value)
    ? await listSnapshots(props.orgId, props.projectId) : []
  if (!latestShots() || request !== loadRequest) return
  snapshots.value = shots
}
/** Lembrete de foto ao cliente, em segundo plano. Resposta antiga (outra obra ou refresh mais novo) é descartada. */
async function checkClientPhotos(request = loadRequest) {
  const isCurrent = clientPhotoGuard.start()
  clientPhotoFailed.value = false
  try {
    const withPhoto = await listNodesWithClientPhoto(props.orgId, props.projectId)
    if (!isCurrent() || request !== loadRequest) return
    clientPhotoNodes.value = withPhoto
  } catch {
    if (!isCurrent() || request !== loadRequest) return
    clientPhotoNodes.value = null
    clientPhotoFailed.value = true
  }
}
/** Ação que só o servidor executa: sem rede, avisa em vez de tentar (o botão já fica desabilitado). */
async function runOnline(action: () => Promise<unknown>, done = '', fields: Partial<typeof synced> = {}, reason?: Ref<string>) {
  if (offline.value) { error.value = NEEDS_NETWORK; return false }
  return run(action, done, fields, reason)
}
// O que a ação em curso está gravando. Não conta como texto a descartar; se ela falhar, volta a contar.
// opening: número desta abertura do item; muda ao fechar, reabrir ou trocar.
let opening = 0
let inFlight: { opening: number; fields: Partial<typeof synced>; reason?: Ref<string>; text?: string } | null = null
// fields: campos que esta ação grava; depois do sucesso a recarga põe neles o valor do servidor. reason: o motivo dela.
async function run(action: () => Promise<unknown>, done: string | ((result: unknown) => string) = '',
  fields: Partial<typeof synced> = {}, reason?: Ref<string>) {
  const item = selectedId.value
  const name = selected.value?.name
  const text = reason?.value
  const openedAs = opening
  inFlight = { opening, fields, reason, text }
  busy.value = true
  error.value = ''
  notice.value = ''
  let result: unknown
  try {
    result = await action()
  } catch (err) {
    // Com outro item aberto, o erro diz de qual é.
    const other = (reason || Object.keys(fields).length) && selectedId.value !== item
    error.value = other ? `${name}: ${errorMessage(err)}` : errorMessage(err)
    busy.value = false
    return false
  } finally { inFlight = null }
  // Só na mesma abertura do item: com outro aberto, o valor gravado passaria por base do novo e apagaria o que foi
  // digitado nele; reaberto, os campos mostram o valor antigo e recebem o do servidor na recarga.
  if (opening === openedAs) {
    Object.assign(synced, fields)
    // Motivo reescrito durante o envio já é de outra ação: fica.
    if (reason && reason.value === text) reason.value = ''
  }
  // A ação já foi gravada (no servidor ou no aparelho): falha ao recarregar não pode sugerir repetir a ação.
  const queued = result === ('queued' satisfies SubmitResult)
  const saved = queued && typeof done !== 'function' ? QUEUED_MESSAGE : ''
  try {
    // Gravado no servidor: a cópia do aparelho é de antes da gravação, então a releitura espera mais pela resposta.
    await refresh(loadRequest, readTree(false, loadRequest, queued ? undefined : BACKGROUND_READ_LIMIT_MS))
    // O servidor pode ter mudado o item (ex.: concluir leva a 100%): os campos voltam ao valor gravado. Se mesmo assim
    // só veio a cópia, eles ficam como foram gravados: o valor antigo seria regravado no próximo "Salvar".
    if (selected.value && (queued || !treeCachedAt.value)) syncValues(selected.value)
    // Só avisa depois de recarregar: quem digita após o aviso não tem o campo sobrescrito pelo valor antigo.
    notice.value = saved || (typeof done === 'function' ? done(result) : done)
  } catch (err) {
    const recorded = saved || (typeof done === 'function' ? (queued ? done(result) : 'A ação foi gravada.') : done) || 'A ação foi gravada.'
    error.value = `${recorded} Não foi possível atualizar a tela: ${errorMessage(err)} Recarregue a página antes de repetir.`
    notice.value = ''
  } finally { busy.value = false }
  return true
}

// Só progresso e status andam em ordem na fila; foto do serviço é independente (não trava nem é travada).
const ORDERED_OPS = new Set([PROGRESS_OP, STATUS_OP])
const orderedOps = (id: string) => (byTarget.value.get(id) ?? []).filter((o) => ORDERED_OPS.has(o.type))

// Envio recusado deste item espera decisão: um novo lançamento ficaria preso atrás dele na fila.
function blockedByError(n: WbsRow) {
  if (!orderedOps(n.id).some((o) => o.status === 'error')) return false
  error.value = 'Este item tem um envio com erro. Na barra de envios, tente de novo ou descarte antes de lançar outro.'
  return true
}

// Último valor que a tela pôs em cada campo. Campo diferente disso foi digitado e não é sobrescrito por
// recarga, fila ou ação em outro campo; só ao trocar de item (force) ou depois de gravar o próprio campo.
const synced = { progress: '', weight: '', planned: '', name: '', parentId: '' }
// Recusa que chega com a tela já fechada fica na fila como erro: sem ela, a medição e a justificativa sumiriam sem aviso.
let screenOpen = true
onScopeDispose(() => { screenOpen = false })
const keepIfClosed = { keepRejected: () => !screenOpen }
const typed = (): typeof synced => ({
  progress: progressForm.value.value, weight: weightForm.value.value, planned: planForm.value.planned,
  name: editForm.value.name, parentId: editForm.value.parentId,
})
const newNodeSaved = trackUnsavedForm(() => [newNode.value.name, newNode.value.weight, newNode.value.unit, newNode.value.plannedQty])
const itemDirty = () => {
  if (!selectedId.value) return false
  const sent = inFlight?.opening === opening ? inFlight : null
  const now = typed()
  return (Object.keys(now) as (keyof typeof synced)[]).some((k) => now[k] !== (sent?.fields[k] ?? synced[k]))
    || [justification, statusReason, weightReason, planReason]
      .some((r) => !!r.value.trim() && !(r === sent?.reason && r.value === sent.text))
}
trackUnsavedEdits(itemDirty)
// Gravação em curso: se a pessoa sair da tela, uma recusa do servidor não teria onde aparecer.
trackUnsavedEdits(() => !!inFlight)
const photoPanels = ref<InstanceType<typeof ServicePhotos>[]>([])

function syncValues(node: WbsRow, force = false) {
  const next = {
    progress: String(node.measurement_method === 'quantity' ? node.executed_qty ?? 0 : node.percent ?? 0),
    weight: String(node.weight), planned: String(node.planned_qty ?? ''), name: node.name, parentId: node.parent_id ?? '',
  }
  const current = typed()
  const keep = (k: keyof typeof synced) => !force && current[k] !== synced[k]
  const value = (k: keyof typeof synced) => (keep(k) ? current[k] : (synced[k] = next[k]))
  progressForm.value.value = value('progress')
  weightForm.value.value = value('weight')
  planForm.value.planned = value('planned')
  editForm.value = { name: value('name'), parentId: value('parentId') }
}

function select(node: WbsRow) {
  if ((itemDirty() || photoPanels.value.some((panel) => panel.hasDraft()))
    && !window.confirm('Fechar este item e descartar o que foi digitado nele?')) return
  opening += 1
  selectedId.value = selectedId.value === node.id ? null : node.id
  progressForm.value.justification = ''
  statusReason.value = ''
  confirming.value = null
  weightForm.value.reason = ''
  planForm.value.reason = ''
  syncValues(node, true)
  // Foco: abre → título do painel; fecha → botão do item (WCAG 2.4.3). Busca por id: ref dentro de v-for vira array.
  void nextTick(() => document.getElementById(selectedId.value ? `wbs-painel-titulo-${selectedId.value}` : `wbs-item-${node.id}`)?.focus())
}

async function savePlan() {
  const n = selected.value
  if (!n) return
  if (!planForm.value.reason.trim()) { error.value = 'Escreva o motivo da mudança.'; return }
  const planned = parseDecimal(planForm.value.planned)
  if (planned === null || planned <= 0) { error.value = 'A quantidade planejada precisa ser maior que zero.'; return }
  await runOnline(() => setPlannedQuantity(n.id, planned, planReason.value), 'Quantidade planejada atualizada.',
    { planned: planForm.value.planned }, planReason)
}

async function toggleInspection() {
  const n = selected.value
  if (!n) return
  if (!planForm.value.reason.trim()) { error.value = 'Escreva o motivo da mudança.'; return }
  await runOnline(() => setRequiresInspection(n.id, !n.requires_inspection, planReason.value),
    n.requires_inspection ? 'Inspeção deixou de ser exigida.' : 'Inspeção passou a ser exigida.', {}, planReason)
}

const lowering = computed(() => {
  const n = selected.value
  if (!n || n.kind !== 'service') return false
  const current = Number(n.measurement_method === 'quantity' ? n.executed_qty ?? 0 : n.percent ?? 0)
  const typed = parseDecimal(progressForm.value.value)
  return typed !== null && typed < current
})

async function saveProgress() {
  const n = selected.value
  if (!n || blockedByError(n)) return
  // Ação nova: o aviso da anterior sai, para não ficar por cima do erro desta.
  notice.value = ''
  const value = parseDecimal(progressForm.value.value)
  if (value === null) { error.value = 'Informe um número (use vírgula ou ponto para decimais).'; return }
  if (n.measurement_method !== 'quantity') {
    const problem = validateProgressChange(Number(n.percent ?? 0), value, progressForm.value.justification)
    if (problem) { error.value = problem; return }
  } else if (lowering.value && !progressForm.value.justification.trim()) {
    error.value = 'Para reduzir o progresso, escreva a justificativa.'
    return
  }
  const quantity = n.measurement_method === 'quantity'
  const payload: ProgressUpdate = {
    nodeId: n.id,
    percent: quantity ? null : value,
    executedQty: quantity ? value : null,
    justification: justification.value || null,
    source: manage.value ? 'admin' : 'field',
  }
  await run(() => submit({
    type: PROGRESS_OP, payload, org_id: props.orgId, project_id: props.projectId, target_id: n.id,
    label: `Progresso: ${n.name} → ${formatNumber(value)}${quantity ? ` ${n.unit ?? ''}` : '%'}`,
  }, undefined, keepIfClosed), 'Progresso salvo.', { progress: progressForm.value.value }, justification)
}

type Transition = { to: OpStatus; label: string; manager: boolean; reason: boolean }
const transitions = computed<Transition[]>(() => {
  const n = selected.value
  if (!n || n.kind !== 'service' || selectedInactive.value) return []
  const all: Record<OpStatus, Transition[]> = {
    not_started: [{ to: 'in_progress', label: 'Iniciar', manager: false, reason: false }],
    in_progress: [{ to: 'finished', label: finishLabel(n.requires_inspection), manager: false, reason: false }],
    suspended: [{ to: 'in_progress', label: 'Retomar', manager: true, reason: false }],
    finished: [{ to: 'in_progress', label: 'Reabrir', manager: true, reason: true }],
    cancelled: [],
    not_applicable: [],
  }
  if (n.op_status === 'cancelled' || n.op_status === 'not_applicable') {
    // Desfazer volta ao estado coerente com o já executado (regra do banco).
    all[n.op_status] = [{ to: Number(n.percent) > 0 ? 'in_progress' : 'not_started', label: 'Desfazer', manager: true, reason: true }]
  }
  const list = [...all[n.op_status as OpStatus]]
  if (['not_started', 'in_progress', 'suspended'].includes(n.op_status as string)) {
    if (n.op_status !== 'suspended') list.push({ to: 'suspended', label: 'Suspender', manager: true, reason: true })
    list.push({ to: 'not_applicable', label: 'Não se aplica', manager: true, reason: true },
      { to: 'cancelled', label: 'Cancelar', manager: true, reason: true })
  }
  return list.filter((t) => (t.manager ? manage.value : canUpdate.value))
})

// Finalizar não pode ser desfeito por quem toca (só o engenheiro reabre): pede confirmação antes.
const confirming = ref<Transition | null>(null)
const noticeEl = ref<HTMLElement | null>(null)
const errorEl = ref<HTMLElement | null>(null)

// O ConfirmDialog prende o foco, trata o Esc e devolve o foco ao botão que abriu.
function askFinish(t: Transition) {
  confirming.value = t
}

function cancelFinish() {
  confirming.value = null
}

function confirmFinish() {
  if (!confirming.value || readOnlyOffline.value || busy.value) return
  void applyStatus(confirming.value, true)
}

async function applyStatus(t: Transition, confirmed = false) {
  const n = selected.value
  // Confirmado: o diálogo fecha antes de qualquer saída, senão um erro ficaria escrito no fundo inerte, com o diálogo aberto.
  if (confirmed) confirming.value = null
  if (!n || blockedByError(n)) {
    if (confirmed) { await nextTick(); errorEl.value?.focus() }
    return
  }
  if (t.to === 'finished' && !manage.value && !confirmed) { await askFinish(t); return }
  confirming.value = null
  if (t.reason && !statusReason.value.trim()) { error.value = 'Escreva a justificativa desta mudança de status.'; return }
  const payload: StatusPayload = { nodeId: n.id, to: t.to, reason: statusReason.value.trim() || null }
  const sent = () => submit({
    type: STATUS_OP, payload, org_id: props.orgId, project_id: props.projectId, target_id: n.id,
    label: queueLabel(n.name, t.to, n.requires_inspection),
  }, undefined, keepIfClosed)
  const confirmation = (result: unknown) => {
    // Estado já relido do servidor (run recarrega antes do aviso); fila offline não afirma o destino.
    const fresh = nodes.value.find((x) => x.id === n.id)
    return statusMessage(t.to, result === 'queued' || cachedAt.value || !fresh ? null : fresh, n.requires_inspection)
  }
  await run(sent, confirmation, {}, statusReason)
  // Se o botão acionado sumiu, o foco iria para o <body>: leva à mensagem de status.
  await nextTick()
  const active = document.activeElement
  if (!active || active === document.body) ((notice.value ? noticeEl.value : null) ?? document.querySelector<HTMLElement>('[data-service-title]'))?.focus()
}

async function saveWeight() {
  const n = selected.value
  if (!n) return
  const value = parseDecimal(weightForm.value.value)
  if (value === null || value < 0) { error.value = 'Informe um peso igual ou maior que zero.'; return }
  if (!weightForm.value.reason.trim()) { error.value = 'Escreva o motivo da mudança de peso.'; return }
  await runOnline(() => setWeight(n.id, value, weightReason.value), 'Peso atualizado.', { weight: weightForm.value.value }, weightReason)
}

async function saveEdit() {
  const n = selected.value
  if (!n) return
  const name = editForm.value.name.trim()
  if (!name) { error.value = 'Informe o nome.'; return }
  const parentId = editForm.value.parentId || null
  const patch = {
    ...(name !== n.name ? { name } : {}),
    ...(parentId !== n.parent_id ? { parent_id: parentId, position: nextPosition(parentId) } : {}),
  }
  if (!Object.keys(patch).length) return
  await runOnline(() => updateNode(props.orgId, n.id, patch), parentId !== n.parent_id ? 'Item movido.' : 'Nome atualizado.',
    { name: editForm.value.name, parentId: editForm.value.parentId })
}

async function toggleVisibility() {
  const n = selected.value
  if (!n) return
  // O PDF de um relatório já publicado não muda: o item e as fotos dele continuam nele até o relatório ser retirado.
  if (n.visible_to_client && !window.confirm('Ocultar este item do cliente? Ele deixa de aparecer no portal, mas continua,'
    + ' com as fotos, nos relatórios já publicados. Para tirá-lo de um relatório, use "Retirar do portal" nesse'
    + ' relatório, na tela Relatórios.')) return
  await runOnline(() => updateNode(props.orgId, n.id, { visible_to_client: !n.visible_to_client }),
    n.visible_to_client ? 'Item oculto do cliente.' : 'Item visível ao cliente na próxima fotografia publicada.')
}

function nextPosition(parentId: string | null) {
  return nodes.value.filter((n) => n.parent_id === parentId).reduce((max, n) => Math.max(max, n.position), 0) + 1
}

// Troca a posição com o irmão vizinho (US-10: reordenar).
async function moveBy(step: -1 | 1) {
  const n = selected.value
  if (!n) return
  const list = orderedSiblings(nodes.value, n)
  const other = list[list.findIndex((x) => x.id === n.id) + step]
  if (!other) return
  const [a, b] = other.position === n.position ? [n.position + step, n.position] : [other.position, n.position]
  await runOnline(async () => {
    await updateNode(props.orgId, n.id, { position: a })
    await updateNode(props.orgId, other.id, { position: b })
  }, 'Ordem atualizada.')
}

async function addNode() {
  const f = newNode.value
  if (!f.name.trim()) { error.value = 'Informe o nome.'; return }
  const weight = parseDecimal(f.weight)
  if (weight === null || weight < 0) { error.value = 'Informe um peso igual ou maior que zero.'; return }
  const planned = parseDecimal(f.plannedQty)
  if (f.kind === 'service' && f.method === 'quantity' && (planned === null || planned <= 0)) {
    error.value = 'A quantidade planejada precisa ser maior que zero.'
    return
  }
  const siblings = nodes.value.filter((n) => (n.parent_id ?? '') === f.parentId)
  // O formulário segue editável durante a gravação: só limpa o campo que ainda tem o valor enviado (como run faz com o motivo).
  const sent = { name: f.name, plannedQty: f.plannedQty, weight: f.weight, unit: f.unit }
  const ok = await runOnline(() => createNode({
    organization_id: props.orgId,
    project_id: props.projectId,
    parent_id: f.parentId || null,
    kind: f.kind,
    name: f.name.trim(),
    weight,
    visible_to_client: f.visibleToClient,
    position: siblings.reduce((max, n) => Math.max(max, n.position), 0) + 1,
    ...(f.kind === 'service'
      ? {
          measurement_method: f.method,
          unit: f.unit.trim() || null,
          planned_qty: f.method === 'quantity' ? planned : null,
          requires_inspection: f.requiresInspection,
        }
      : {}),
  }), 'Item incluído na EAP.')
  if (!ok) return
  const now = newNode.value
  const name = now.name === sent.name ? '' : now.name
  const plannedQty = now.plannedQty === sent.plannedQty ? '' : now.plannedQty
  newNode.value = { ...now, name, plannedQty }
  // Digitado durante a gravação continua contando para a pergunta de "não salvo".
  if (!name && !plannedQty && now.weight === sent.weight && now.unit === sent.unit) newNodeSaved()
}

const formatNumber = (v: number | string | null) =>
  v === null ? '—' : new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(Number(v))

watch([() => props.orgId, () => props.projectId], () => load(), { immediate: true })
// Outro ?servico= na mesma obra: abre o novo (com a árvore já na tela) ou na próxima leitura que o achar.
watch(() => route.query.servico, () => { followedLink = ''; followLink() })
// Troca de conta ou saída em outra aba (o guarda do roteador só roda na navegação): nada da conta anterior fica na
// tela, as leituras dela são canceladas e a EAP é lida de novo com a sessão nova.
watch(() => session.user?.id ?? null, (now, before) => {
  if (now === before) return
  loadRequest++
  reads.abort()
  clearState()
  error.value = ''
  loading.value = false
  if (now) void load()
})

// Fila enviada ou rede de volta: a tela troca a cópia do aparelho pelo que o servidor gravou.
// Os campos do formulário não são tocados (o usuário pode estar digitando).
async function resync() {
  if (busy.value || loading.value) return
  if (!projectName.value) { if (error.value) await load(); return }
  // Permissões vindas do aparelho: relê tudo (sem tirar a cópia da tela antes da resposta), não só a árvore.
  if (accessCachedAt.value) { await load(false, true); return }
  const request = loadRequest
  try { await refresh(request) } catch (err) {
    // Falha de rede: segue com o que está na tela (o aviso de cache continua). Recusa: sai tudo, como na carga.
    if (request !== loadRequest || classifyFailure(err) === 'network') return
    clearState()
    error.value = errorMessage(err)
  }
}
watch(() => syncState.lastSentAt, () => void resync())
// A fila do aparelho (liveQuery) chega depois do refresh: quando entra um envio novo do item aberto, o campo
// passa a mostrar o valor provisório (base para a próxima redução ou transição).
// Foto tirada sem rede não mexe nos campos (o usuário pode estar digitando o progresso).
watch(() => orderedOps(selectedId.value ?? '').filter((o) => o.status === 'pending').length, (now, before) => {
  if (now > before && selected.value) syncValues(selected.value)
})
const onOnline = () => { online.value = true; if (cachedAt.value || !projectName.value) void resync() }
const onOffline = () => { online.value = false }
window.addEventListener('online', onOnline)
window.addEventListener('offline', onOffline)
onScopeDispose(() => {
  loadRequest++
  reads.abort()
  clientPhotoGuard.invalidate()
  window.removeEventListener('online', onOnline)
  window.removeEventListener('offline', onOffline)
})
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
      title="EAP e progresso"
      :subtitle="projectName || undefined"
      :cells="[
        { label: 'Físico', value: formatProgress(progress.project.physical) },
        { label: 'Validado', value: formatProgress(progress.project.validated) },
      ]"
    />
    <p
      v-if="progress.project.weightsDefaulted"
      class="tag tag-alerta tag-quebra"
    >
      Pesos não definidos na raiz da obra: média simples entre os itens.
    </p>
    <p class="hint">
      Físico é o que foi executado. Validado conta só serviços concluídos e, quando exigido, com inspeção aprovada.
      Cada nível pondera os itens pelo peso relativo entre irmãos.
    </p>
    <p
      v-if="projectClosed"
      class="hint"
    >
      Obra arquivada ou cancelada: a EAP fica só para consulta.
    </p>
    <p
      v-if="error"
      ref="errorEl"
      class="error action-result"
      role="alert"
      tabindex="-1"
    >
      {{ error }}
    </p>
    <div
      role="status"
      aria-atomic="true"
      data-testid="envio-com-erro"
    >
      <p
        v-if="sendFailures.length"
        class="warning"
      >
        Envio guardado neste aparelho com erro: {{ sendFailures.join(', ') }}.
      </p>
    </div>
    <p
      v-if="cachedAt"
      class="warning"
      role="status"
    >
      O servidor ainda não respondeu. Mostrando a EAP salva no aparelho em {{ formatDateTime(cachedAt) }}; o progresso pode estar desatualizado.
      <button
        type="button"
        class="button-secondary"
        :disabled="readOnlyOffline || loading"
        @click="load(true)"
      >
        Tentar de novo
      </button>
    </p>
    <!-- Região viva sempre montada (anuncia o aviso); o botão de fechar fica fora dela. -->
    <div
      class="notice-row"
      :class="{ 'action-result': notice }"
    >
      <p
        ref="noticeEl"
        role="status"
        tabindex="-1"
        :class="{ success: notice }"
      >
        {{ notice }}
      </p>
      <button
        v-if="notice"
        type="button"
        class="link"
        @click="notice = ''"
      >
        Fechar aviso
      </button>
    </div>
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      <template v-if="clientPhotoNodes && validatedWithoutPhotoCount">
        {{ validatedWithoutPhotoCount === 1 ? '1 serviço validado está sem foto visível ao cliente.'
          : `${validatedWithoutPhotoCount} serviços validados estão sem foto visível ao cliente.` }}
      </template>
    </p>
    <p
      v-if="clientPhotoFailed && !cachedAt"
      class="warning"
      role="alert"
    >
      Não foi possível conferir quais serviços validados têm foto visível ao cliente.
      <button
        type="button"
        @click="checkClientPhotos()"
      >
        Tentar de novo
      </button>
    </p>
    <p
      v-if="loading"
      role="status"
    >
      {{ projectName ? 'Atualizando a EAP…' : 'Carregando EAP…' }}
    </p>
    <p v-else-if="!projectName && !error">
      Obra indisponível.
    </p>

    <template v-if="projectName">
      <p v-if="!nodes.length">
        A EAP desta obra ainda está vazia.
        {{ manage ? 'Aplique um modelo em "Modelos" ou inclua o primeiro item em "Incluir item", mais abaixo.' : 'Peça ao administrador ou ao engenheiro para montá-la.' }}
      </p>
      <ul
        v-else
        class="list"
      >
        <li
          v-for="item in rows"
          :key="item.node.id"
          :style="{ paddingLeft: `min(${item.depth * 1.25}rem, 12vw)` }"
        >
          <div class="row-main">
            <button
              :id="`wbs-item-${item.node.id}`"
              class="link item-toggle"
              type="button"
              :aria-expanded="selectedId === item.node.id"
              :aria-controls="selectedId === item.node.id ? `wbs-painel-${item.node.id}` : undefined"
              @click="select(item.node)"
            >
              <span aria-hidden="true">{{ selectedId === item.node.id ? '▾' : '▸' }}</span>
              <strong>{{ item.node.name }}</strong>
            </button>
            <span class="row-meta">
              {{ item.node.kind === 'group' ? 'Grupo' : methodLabels[item.node.measurement_method ?? 'percent'] }}
              · {{ weightSummary(item.node.weight, item.share, formatNumber) }}
              <template v-if="item.node.measurement_method === 'quantity'">
                · {{ formatNumber(item.node.executed_qty) }} de {{ formatNumber(item.node.planned_qty) }} {{ item.node.unit }}
              </template>
            </span>
            <span
              v-if="progress.byNode.get(item.node.id)?.weightsDefaulted"
              class="tag tag-alerta tag-quebra"
            >Pesos não definidos: média simples</span>
          </div>
          <div class="row-aside">
            <PhotoButton
              v-if="item.node.kind === 'service' && canUpdate && !inactive.has(item.node.id)"
              :org-id="orgId"
              :project-id="projectId"
              :node-id="item.node.id"
              :node-name="item.node.name"
              :can-choose-visibility="manage"
              @status="photoStatus"
            />
            <span
              v-if="!item.node.active"
              class="tag"
            >Inativo</span>
            <span
              v-else-if="inactive.has(item.node.id)"
              class="tag"
            >Em grupo inativo</span>
            <span
              v-if="item.node.visible_to_client"
              class="tag"
            >Visível ao cliente</span>
            <span
              v-if="serviceStatus(item.node)"
              class="tag"
              :class="{ 'tag-ok': serviceStatus(item.node)?.ok }"
            >{{ serviceStatus(item.node)?.label }}</span>
            <span
              v-if="item.node.quality_status && qualityLabels[item.node.quality_status]"
              class="tag"
              :class="{ 'tag-ok': item.node.quality_status === 'approved', 'tag-alerta': item.node.quality_status !== 'approved' }"
            >{{ qualityLabels[item.node.quality_status] }}</span>
            <span
              v-if="validatedWithoutClientPhoto(item.node, clientPhotoNodes)"
              class="tag tag-alerta"
              title="Este serviço foi validado, mas nenhuma foto dele está marcada como visível ao cliente."
            >Validado sem foto visível ao cliente</span>
            <span
              v-if="byTarget.get(item.node.id)"
              class="tag tag-alerta"
              :title="byTarget.get(item.node.id)?.map((o) => o.label).join('\n')"
            >{{ byTarget.get(item.node.id)?.some((o) => o.status === 'error') ? 'erro no envio' : 'salvo no aparelho' }}</span>
            <span>Executado {{ formatProgress(progress.byNode.get(item.node.id)?.physical ?? null) }}</span>
            <span class="muted">Validado {{ formatProgress(progress.byNode.get(item.node.id)?.validated ?? null) }}</span>
          </div>
          <section
            v-if="selected && selectedId === item.node.id"
            :id="`wbs-painel-${item.node.id}`"
            class="card-narrow item-panel"
            :aria-labelledby="`wbs-painel-titulo-${item.node.id}`"
            @keydown.esc="select(item.node)"
          >
            <h2
              :id="`wbs-painel-titulo-${item.node.id}`"
              data-service-title
              tabindex="-1"
            >
              {{ selected.name }}
            </h2>
            <button
              type="button"
              class="button-secondary"
              @click="select(item.node)"
            >
              Fechar item
            </button>
            <p
              v-if="selectedInactive"
              class="hint"
            >
              Item inativo ou dentro de grupo inativo: fica fora do cálculo e não recebe lançamentos. Reative para voltar a usar.
            </p>

            <form
              v-if="selected.kind === 'service' && canUpdate && !selectedInactive && ['not_started', 'in_progress'].includes(selected.op_status ?? '')"
              class="inline-form"
              @submit.prevent="saveProgress"
            >
              <label class="field">
                {{ selected.measurement_method === 'quantity' ? `Quantidade executada (${selected.unit || 'unid.'})` : 'Percentual executado (%)' }}
                <input
                  v-model="progressForm.value"
                  inputmode="decimal"
                  required
                  :disabled="readOnlyOffline || busy"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                >
              </label>
              <label
                v-if="lowering"
                class="field"
              >
                Justificativa da redução
                <input
                  v-model="progressForm.justification"
                  required
                  maxlength="1000"
                  :disabled="readOnlyOffline || busy"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                >
              </label>
              <button
                type="submit"
                :disabled="readOnlyOffline || busy"
                :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
              >
                Salvar progresso
              </button>
            </form>
            <p
              v-else-if="selected.kind === 'group'"
              class="hint"
            >
              O progresso do grupo é calculado pelos itens dentro dele.
            </p>

            <div
              v-if="transitions.length"
              class="actions"
            >
              <label
                v-if="transitions.some((t) => t.reason)"
                class="field"
              >
                Justificativa (obrigatória para suspender, reabrir, cancelar, marcar "não se aplica" ou desfazer)
                <input
                  v-model="statusReason"
                  :disabled="readOnlyOffline"
                  maxlength="1000"
                >
              </label>
              <button
                v-for="t in transitions"
                :key="t.to"
                :class="{ 'button-secondary': t.to !== 'finished' && t.to !== 'in_progress' }"
                type="button"
                :data-transition="t.to"
                :disabled="readOnlyOffline || busy"
                :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                @click="applyStatus(t)"
              >
                {{ t.label }}
              </button>
            </div>
            <ConfirmDialog
              return-focus="[data-transition='finished']"
              :open="!!confirming"
              :title="finishConfirmation(selected.name, selected.requires_inspection).question"
              :confirm-label="finishConfirmation(selected.name, selected.requires_inspection).confirm"
              :cancel-label="finishConfirmation(selected.name, selected.requires_inspection).cancel"
              :confirm-disabled="readOnlyOffline || busy"
              :confirm-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
              @confirm="confirmFinish"
              @cancel="cancelFinish"
            />

            <fieldset
              v-if="manage"
              class="plain"
              :disabled="readOnlyOffline"
            >
              <p
                v-if="offline"
                class="hint"
                role="status"
                data-testid="precisa-internet"
              >
                Precisa de internet para editar a estrutura, peso, planejado, inspeção, ordem e visibilidade.
                Progresso, status e fotos seguem salvos no aparelho.
              </p>
              <form
                class="inline-form"
                @submit.prevent="saveEdit"
              >
                <label class="field">
                  Nome
                  <input
                    v-model="editForm.name"
                    maxlength="200"
                    required
                  >
                </label>
                <label class="field">
                  Dentro de
                  <select v-model="editForm.parentId">
                    <option value="">Raiz da obra</option>
                    <option
                      v-for="g in moveTargets"
                      :key="g.id"
                      :value="g.id"
                    >{{ g.name }}</option>
                  </select>
                </label>
                <button
                  class="button-secondary"
                  type="submit"
                  :disabled="readOnlyOffline || busy || offline"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  :title="offline ? NEEDS_NETWORK : undefined"
                >
                  Salvar nome e local
                </button>
              </form>
              <form
                class="inline-form"
                @submit.prevent="saveWeight"
              >
                <label class="field">
                  Peso
                  <input
                    v-model="weightForm.value"
                    inputmode="decimal"
                    required
                  >
                </label>
                <label class="field">
                  Motivo da mudança
                  <input
                    v-model="weightForm.reason"
                    maxlength="1000"
                    required
                  >
                </label>
                <button
                  class="button-secondary"
                  type="submit"
                  :disabled="readOnlyOffline || busy || offline"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  :title="offline ? NEEDS_NETWORK : undefined"
                >
                  Salvar peso
                </button>
              </form>
              <p
                v-if="selected.kind === 'service' && !selectedInactive && selectedSetAside"
                class="hint"
              >
                Serviço cancelado ou não se aplica: desfaça o status para mudar o planejado ou a exigência de inspeção.
              </p>
              <form
                v-else-if="selected.kind === 'service' && !selectedInactive"
                class="inline-form"
                @submit.prevent="savePlan"
              >
                <label
                  v-if="selected.measurement_method === 'quantity'"
                  class="field"
                >
                  Quantidade planejada ({{ selected.unit || 'unid.' }})
                  <input
                    v-model="planForm.planned"
                    inputmode="decimal"
                    required
                  >
                </label>
                <label class="field">
                  Motivo (planejado ou inspeção)
                  <input
                    v-model="planForm.reason"
                    maxlength="1000"
                  >
                </label>
                <button
                  v-if="selected.measurement_method === 'quantity'"
                  class="button-secondary"
                  type="submit"
                  :disabled="readOnlyOffline || busy || offline"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  :title="offline ? NEEDS_NETWORK : undefined"
                >
                  Salvar planejado
                </button>
                <button
                  class="button-secondary"
                  type="button"
                  :disabled="readOnlyOffline || busy || offline"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  :title="offline ? NEEDS_NETWORK : undefined"
                  @click="toggleInspection"
                >
                  {{ selected.requires_inspection ? 'Deixar de exigir inspeção' : 'Exigir inspeção' }}
                </button>
              </form>
              <div class="actions">
                <button
                  class="button-secondary"
                  type="button"
                  :disabled="readOnlyOffline || busy || offline"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  :title="offline ? NEEDS_NETWORK : undefined"
                  @click="runOnline(() => updateNode(orgId, selected!.id, { active: !selected!.active }), selected.active ? 'Item inativado.' : 'Item reativado.')"
                >
                  {{ selected.active ? 'Inativar' : 'Reativar' }}
                </button>
                <button
                  class="button-secondary"
                  type="button"
                  :disabled="readOnlyOffline || busy || offline"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  :title="offline ? NEEDS_NETWORK : undefined"
                  :aria-label="`${selected.visible_to_client ? 'Ocultar do cliente' : 'Mostrar ao cliente'}: serviço ${selected.name}`"
                  @click="toggleVisibility"
                >
                  {{ selected.visible_to_client ? 'Ocultar do cliente' : 'Mostrar ao cliente' }}
                </button>
                <button
                  class="button-secondary"
                  type="button"
                  :disabled="readOnlyOffline || busy || offline"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  :title="offline ? NEEDS_NETWORK : undefined"
                  aria-label="Subir uma posição"
                  @click="moveBy(-1)"
                >
                  Subir
                </button>
                <button
                  class="button-secondary"
                  type="button"
                  :disabled="readOnlyOffline || busy || offline"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  :title="offline ? NEEDS_NETWORK : undefined"
                  aria-label="Descer uma posição"
                  @click="moveBy(1)"
                >
                  Descer
                </button>
                <button
                  class="button-secondary"
                  type="button"
                  :disabled="readOnlyOffline || busy || offline"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  :title="offline ? NEEDS_NETWORK : undefined"
                  @click="runOnline(() => duplicateSubtree(selected!.id), 'Item duplicado.')"
                >
                  Duplicar
                </button>
                <button
                  v-if="selected.kind === 'service' && selected.op_status === 'not_started' && Number(selected.percent) === 0"
                  class="button-secondary"
                  type="button"
                  :disabled="readOnlyOffline || busy || offline"
                  :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                  :title="offline ? NEEDS_NETWORK : undefined"
                  @click="runOnline(() => convertToGroup(selected!.id), 'Serviço convertido em grupo.')"
                >
                  Converter em grupo
                </button>
              </div>
            </fieldset>
            <ServicePhotos
              v-if="selected.kind === 'service'"
              ref="photoPanels"
              :org-id="orgId"
              :project-id="projectId"
              :node-id="selected.id"
              :node-name="selected.name"
              :can-capture="canUpdate && !selectedInactive"
              :manage="manage"
              @status="photoStatus"
            />
          </section>
        </li>
      </ul>

      <fieldset
        v-if="manage"
        class="plain"
        :disabled="readOnlyOffline"
      >
        <WbsTemplates
          :org-id="orgId"
          :project-id="projectId"
          :groups="groups.filter((g) => !inactive.has(g.id))"
          :has-items="nodes.some((n) => !inactive.has(n.id))"
          :reload="refresh"
          :offline="offline"
        />

        <form
          class="card-narrow"
          aria-label="Incluir item na EAP"
          @submit.prevent="addNode"
        >
          <h2>Incluir item</h2>
          <label class="field">
            Nome
            <input
              v-model="newNode.name"
              maxlength="200"
              required
            >
          </label>
          <label class="field">
            Tipo
            <select v-model="newNode.kind">
              <option value="group">Grupo (etapa)</option>
              <option value="service">Serviço</option>
            </select>
          </label>
          <label class="field">
            Dentro de
            <select v-model="newNode.parentId">
              <option value="">Raiz da obra</option>
              <option
                v-for="g in groups"
                :key="g.id"
                :value="g.id"
              >{{ g.name }}</option>
            </select>
          </label>
          <label class="field">
            Peso (relativo aos itens do mesmo nível)
            <input
              v-model="newNode.weight"
              inputmode="decimal"
            >
          </label>
          <template v-if="newNode.kind === 'service'">
            <label class="field">
              Medição
              <select v-model="newNode.method">
                <option value="percent">Percentual</option>
                <option value="quantity">Quantidade</option>
              </select>
            </label>
            <label class="field">
              Unidade (opcional)
              <input
                v-model="newNode.unit"
                maxlength="20"
              >
            </label>
            <label
              v-if="newNode.method === 'quantity'"
              class="field"
            >
              Quantidade planejada
              <input
                v-model="newNode.plannedQty"
                inputmode="decimal"
                required
              >
            </label>
            <label class="check">
              <input
                v-model="newNode.requiresInspection"
                type="checkbox"
              >
              Exige inspeção para contar como validado
            </label>
          </template>
          <label class="check">
            <input
              v-model="newNode.visibleToClient"
              type="checkbox"
            >
            Visível ao cliente (aparece na próxima fotografia publicada)
          </label>
          <button
            type="submit"
            :disabled="readOnlyOffline || busy || offline"
            :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
            :title="offline ? NEEDS_NETWORK : undefined"
          >
            Incluir
          </button>
        </form>
      </fieldset>

      <section
        v-if="manage || canPublish"
        aria-label="Snapshots de progresso"
      >
        <h2>Fotografias do progresso</h2>
        <p class="hint">
          O sistema registra uma fotografia toda semana (domingo, 23h). O cliente só vê a última fotografia publicada.
        </p>
        <div
          v-if="manage"
          class="actions"
        >
          <button
            class="button-secondary"
            type="button"
            :disabled="readOnlyOffline || busy || offline"
            :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
            :title="offline ? NEEDS_NETWORK : undefined"
            @click="runOnline(() => takeSnapshot(projectId), 'Fotografia registrada.')"
          >
            Registrar fotografia agora
          </button>
        </div>
        <ul
          v-if="snapshots.length"
          class="list"
        >
          <li
            v-for="s in snapshots"
            :key="s.id"
          >
            <div class="row-main">
              <strong>{{ formatDate(new Date(s.taken_at)) }}</strong>
              <span class="row-meta">
                {{ s.kind === 'weekly' ? 'Semanal' : s.kind === 'manual' ? 'Manual' : 'Relatório' }}
                · físico {{ formatProgress(s.physical_percent === null ? null : Number(s.physical_percent)) }}
                · validado {{ formatProgress(s.validated_percent === null ? null : Number(s.validated_percent)) }}
              </span>
            </div>
            <div class="row-aside">
              <span
                v-if="s.published"
                class="tag tag-ok"
              >Publicada</span>
              <button
                v-else
                class="button-secondary"
                type="button"
                :disabled="readOnlyOffline || busy || offline"
                :aria-describedby="readOnlyOffline ? 'faixa-somente-leitura' : undefined"
                :title="offline ? NEEDS_NETWORK : undefined"
                @click="runOnline(() => publishSnapshot(s.id), 'Fotografia publicada para o cliente.')"
              >
                Publicar ao cliente
              </button>
            </div>
          </li>
        </ul>
      </section>
    </template>
  </main>
</template>

<style scoped>
.item-panel {
  flex: 1 1 100%;
  min-width: 0;
  width: auto;
  max-width: 32rem;
  padding: 1rem;
  background: var(--concreto);
  border-radius: var(--raio);
}
.item-toggle { display: inline-flex; align-items: center; gap: 0.375rem; text-align: left; }
.tag-quebra {
  white-space: normal;
  overflow-wrap: anywhere;
}
/* Em 360 px, selos longos quebram em vez de empurrar a lista para o lado. */
@media (max-width: 40rem) { .list .tag { white-space: normal; overflow-wrap: anywhere; } }
</style>
