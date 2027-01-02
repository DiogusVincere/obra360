<script setup lang="ts">
// Fotos do serviço selecionado: captura com local/descrição/serviço oculto (US-15/16), galeria e escolha do que
// o cliente vê (US-17). Fotos ainda no aparelho aparecem com a etiqueta "salvo no aparelho".
import { READ_ONLY_REASON, readOnlyOffline } from '@/features/offline/readOnlyMode'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useSessionStore } from '@/features/auth/session'
import { syncState } from '@/features/offline/sync'
import { useOutbox } from '@/features/offline/useOutbox'
import { errorMessage } from '@/shared/lib/errors'
import { trackUnsavedEdits } from '@/shared/lib/unsavedEdits'
import { formatDateTime } from '@/shared/lib/format'
import { formatReportDay, reportTitle } from '@/features/reports/api'
import {
  getNodeHiddenWork, listPublishedReportsWithPhoto, listServicePhotos, photoStorage, setPhotoVisibility, type PhotoVariant,
  type ServicePhoto,
} from './api'
import { localThumbUrl, PHOTO_OP } from './offline'
import { useCapture, type CaptureStatus } from './useCapture'

const props = defineProps<{
  orgId: string; projectId: string; nodeId: string; nodeName: string; canCapture: boolean; manage: boolean
}>()
const emit = defineEmits<{ status: [CaptureStatus] }>()

const session = useSessionStore()
const { byTarget } = useOutbox(computed(() => session.user?.id))
const { working, capture } = useCapture()
const form = ref({ locationText: '', description: '', hiddenWork: false, visible: false })
// O local fica no campo depois do envio, para a próxima foto: o que já foi com uma foto não conta como não salvo.
let sentLocation = ''
const hasDraft = () => !!form.value.description.trim()
  || (!!form.value.locationText.trim() && form.value.locationText !== sentLocation)
trackUnsavedEdits(hasDraft)
// Trocar de serviço na EAP desmonta este formulário: a tela pergunta antes.
defineExpose({ hasDraft })
const input = ref<HTMLInputElement | null>(null)
const photos = ref<ServicePhoto[]>([])
const thumbs = ref(new Map<string, string>())
// URL assinada vale 5 min: renova a miniatura depois de 4 min.
const thumbAt = new Map<string, number>()
const THUMB_TTL = 4 * 60_000
// Cada miniatura é uma chamada à função: poucas de cada vez e só as primeiras; "Ver mais fotos" pede as seguintes.
const SHOWN_STEP = 12
const THUMB_PARALLEL = 4
const shown = ref(SHOWN_STEP)
let listRequest = 0
const localThumbs = ref(new Map<string, string>())
const loadError = ref('')
const loading = ref(false)
const offline = ref(false)
// Nome da foto para quem usa leitor de tela: a descrição, ou a data e hora se não houver. Os botões repetidos por foto o usam.
const photoName = (p: ServicePhoto) => p.description?.trim() || formatDateTime(p.captured_at ?? p.uploaded_at)
// Publicar/ocultar e abrir o original falam com o servidor: sem rede ficam desabilitados.
const online = ref(typeof navigator === 'undefined' || navigator.onLine)
const NEEDS_NETWORK = 'Precisa de internet.'
// Galeria aberta sem internet: quando a rede volta, ela se carrega sozinha.
const setOnline = () => { online.value = true; if (offline.value) void load() }
const setOffline = () => { online.value = false }
window.addEventListener('online', setOnline)
window.addEventListener('offline', setOffline)

const pending = computed(() => (byTarget.value.get(props.nodeId) ?? []).filter((o) => o.type === PHOTO_OP))

/** Miniaturas por URL assinada curta (5 min): só as exibidas, poucas por vez para não sobrecarregar a rede de obra. */
async function loadThumbs(current: () => boolean) {
  const queue = photos.value.slice(0, shown.value)
    .filter((p) => !(thumbs.value.has(p.id) && Date.now() - (thumbAt.get(p.id) ?? 0) < THUMB_TTL))
  let next = 0
  const worker = async () => {
    while (next < queue.length && current()) {
      const p = queue[next++]!
      const url = await photoStorage.getSignedUrl(p.id, 'thumb').catch(() => null)
      if (!current()) return
      if (url) { thumbs.value.set(p.id, url); thumbAt.set(p.id, Date.now()) }
    }
  }
  await Promise.all(Array.from({ length: THUMB_PARALLEL }, worker))
}
function showMore() {
  const node = props.nodeId
  shown.value += SHOWN_STEP
  void loadThumbs(() => node === props.nodeId)
}

async function load() {
  const node = props.nodeId
  const request = ++listRequest
  const current = () => request === listRequest && node === props.nodeId
  loading.value = true
  loadError.value = ''
  try {
    const list = await listServicePhotos(node)
    // Pedido mais antigo que chega depois não substitui a lista mais nova.
    if (!current()) return
    photos.value = list
    offline.value = false
    await loadThumbs(current)
  } catch (err) {
    if (!navigator.onLine) offline.value = true
    else if (current()) loadError.value = errorMessage(err)
  } finally { if (current()) loading.value = false }
}

// Serviço oculto na EAP: a caixa começa marcada e fica travada (foto comum nele não vale como evidência na FVS).
const nodeHidden = ref(false)
async function loadNodeFlag() {
  const node = props.nodeId
  nodeHidden.value = false
  form.value.hiddenWork = false
  const hidden = await getNodeHiddenWork(node, { userId: session.user?.id ?? null, orgId: props.orgId, projectId: props.projectId })
  if (node !== props.nodeId || hidden === null) return
  nodeHidden.value = hidden
  if (hidden) form.value.hiddenWork = true
}

watch(() => props.nodeId, () => {
  photos.value = []; shown.value = SHOWN_STEP; thumbs.value = new Map(); thumbAt.clear(); void load(); void loadNodeFlag()
}, { immediate: true })
// Galeria aberta por muito tempo: renova as miniaturas antes de a URL vencer.
const refreshTimer = setInterval(() => { if (photos.value.length && !loading.value) void load() }, THUMB_TTL)
// Uma foto deste serviço acabou de subir: atualiza a galeria (progresso e fotos de outro serviço não recarregam).
watch(() => syncState.sentCount, () => {
  const sent = syncState.lastSent
  if (sent?.type === PHOTO_OP && sent.target_id === props.nodeId) void load()
})
watch(pending, async (list) => {
  // Foto que saiu da fila (enviada ou descartada): libera a miniatura local da memória.
  const live = new Set(list.map((o) => o.op_id))
  for (const [id, url] of localThumbs.value) {
    if (!live.has(id)) { URL.revokeObjectURL(url); localThumbs.value.delete(id) }
  }
  for (const op of list) {
    if (!localThumbs.value.has(op.op_id)) {
      const url = await localThumbUrl(op.op_id)
      if (url) localThumbs.value.set(op.op_id, url)
    }
  }
}, { immediate: true })
onBeforeUnmount(() => {
  clearInterval(refreshTimer)
  window.removeEventListener('online', setOnline)
  window.removeEventListener('offline', setOffline)
  for (const url of localThumbs.value.values()) URL.revokeObjectURL(url)
})

const MISSING_LOCATION = 'Em serviço oculto, informe o local (pavimento, cômodo, elemento).'
const missingLocation = () => form.value.hiddenWork && !form.value.locationText.trim()

// Confere o formulário antes de abrir a câmera: a foto tirada não se perde por falta do local.
function pick() {
  if (missingLocation()) { emit('status', { kind: 'error', text: MISSING_LOCATION }); return }
  input.value?.click()
}

async function onFile(event: Event) {
  const target = event.target as HTMLInputElement
  if (missingLocation()) {
    emit('status', { kind: 'error', text: MISSING_LOCATION })
    target.value = ''
    return
  }
  const { locationText, description } = form.value
  const status = await capture(target.files?.[0], {
    orgId: props.orgId, projectId: props.projectId, nodeId: props.nodeId, nodeName: props.nodeName,
    description, locationText,
    hiddenWork: form.value.hiddenWork, visible: props.manage && form.value.visible,
  })
  target.value = ''
  if (!status) return
  emit('status', status)
  // photoId sem 'notice': recusada, mas guardada na fila com este texto.
  if (status.kind === 'notice' || status.photoId) {
    // Texto escrito durante o envio já é da próxima foto.
    if (form.value.description === description) form.value.description = ''
    sentLocation = locationText
  }
}

// A aba abre no clique (o navegador bloqueia janela aberta depois de esperar a rede) e recebe a URL quando chega.
async function open(photo: ServicePhoto, variant: PhotoVariant) {
  const tab = window.open('about:blank', '_blank')
  if (tab) tab.opener = null
  try {
    const url = await photoStorage.getSignedUrl(photo.id, variant)
    if (tab) tab.location.replace(url)
    else window.open(url, '_blank', 'noopener')
  } catch (err) {
    tab?.close()
    emit('status', { kind: 'error', text: errorMessage(err) })
  }
}

async function hideConfirmation(photoId: string) {
  const generic = 'Ocultar esta foto do cliente? Ela sai da galeria do portal.'
  // Consulta que falha não impede esconder a foto: volta o aviso de antes, sem a lista.
  const reports = await listPublishedReportsWithPhoto(photoId).catch(() => null)
  if (!reports) return `${generic} Se ela estiver em relatório já publicado, continua nele até você retirá-lo do portal.`
  if (!reports.length) return generic
  const list = reports.map((r) => `- ${reportTitle(r.kind)} (${formatReportDay(r.period_start)} a ${formatReportDay(r.period_end)})`)
  return ['Ocultar esta foto do cliente? Ela sai da galeria do portal, mas continua nestes relatórios já publicados:',
    ...list, 'Para tirá-la de cada um, use "Retirar do portal" nesse relatório, na tela Relatórios. O sistema não retira'
      + ' relatório sozinho.'].join('\n')
}

// Foto com troca de visibilidade em curso: um segundo clique não manda o mesmo valor de novo.
const toggling = ref(new Set<string>())
async function toggleVisible(photo: ServicePhoto) {
  if (toggling.value.has(photo.id)) return
  toggling.value = new Set(toggling.value).add(photo.id)
  const next = !photo.visible_to_client
  try {
    // O PDF de um relatório já publicado não muda: a foto continua nele até o relatório ser retirado do portal.
    if (!next && !window.confirm(await hideConfirmation(photo.id))) return
    await setPhotoVisibility(photo.id, next)
    // A lista pode ter sido trocada por uma recarga durante o envio: grava no item da lista de agora.
    const current = photos.value.find((item) => item.id === photo.id)
    if (current) current.visible_to_client = next
    photo.visible_to_client = next
    // Recarga em curso pode ter lido antes da gravação: refaz depois dela.
    if (loading.value) void load()
    emit('status', { kind: 'notice', text: next ? 'Foto visível ao cliente.' : 'Foto oculta do cliente.' })
  } catch (err) { emit('status', { kind: 'error', text: errorMessage(err) }) }
  finally { toggling.value = new Set([...toggling.value].filter((id) => id !== photo.id)) }
}
</script>

<template>
  <section
    class="photos"
    aria-label="Fotos do serviço"
  >
    <h3>Fotos</h3>
    <fieldset
      v-if="canCapture"
      class="plain"
      :disabled="readOnlyOffline"
    >
      <form
        class="inline-form"
        @submit.prevent="pick"
      >
        <label class="field">
          Local (pavimento, cômodo, elemento){{ form.hiddenWork ? ' — obrigatório em serviço oculto' : '' }}
          <input
            v-model="form.locationText"
            maxlength="200"
            :required="form.hiddenWork"
            :aria-required="form.hiddenWork"
            placeholder="Ex.: 2º pavimento · banheiro · parede hidráulica"
          >
        </label>
        <label class="field">
          Descrição
          <input
            v-model="form.description"
            maxlength="500"
          >
        </label>
        <label class="check">
          <input
            v-model="form.hiddenWork"
            type="checkbox"
            :disabled="nodeHidden"
          >
          Serviço oculto (o arquivo original fica guardado, com acesso só de admin e engenheiro){{ nodeHidden
            ? ' — este serviço está marcado como oculto na EAP' : '' }}
        </label>
        <label
          v-if="manage"
          class="check"
        >
          <input
            v-model="form.visible"
            type="checkbox"
          >
          Visível ao cliente
        </label>
        <button
          type="submit"
          :disabled="working"
          :title="readOnlyOffline ? READ_ONLY_REASON : undefined"
        >
          {{ working ? 'Salvando foto…' : 'Tirar foto' }}
        </button>
        <input
          ref="input"
          type="file"
          accept="image/jpeg,image/webp"
          capture="environment"
          hidden
          data-testid="foto-detalhada"
          @change="onFile"
        >
      </form>
    </fieldset>

    <div role="status">
      <p
        v-if="offline"
        class="muted"
      >
        Sem conexão: a galeria aparece quando a internet voltar.
      </p>
    </div>
    <div role="alert">
      <p
        v-if="loadError"
        class="error"
      >
        {{ loadError }}
      </p>
    </div>
    <ul
      v-if="pending.length || photos.length"
      class="photo-grid"
    >
      <li
        v-for="op in pending"
        :key="op.op_id"
      >
        <img
          v-if="localThumbs.get(op.op_id)"
          :src="localThumbs.get(op.op_id)"
          alt="Foto ainda no aparelho"
        >
        <span class="tag tag-alerta">{{ op.status === 'error' ? 'erro no envio' : 'salvo no aparelho' }}</span>
      </li>
      <li
        v-for="p in photos.slice(0, shown)"
        :key="p.id"
      >
        <button
          type="button"
          class="link"
          :aria-label="`Abrir foto de ${formatDateTime(p.captured_at ?? p.uploaded_at)}`"
          @click="open(p, 'display')"
        >
          <img
            v-if="thumbs.get(p.id)"
            :src="thumbs.get(p.id)"
            alt=""
          >
          <span v-else>Abrir</span>
        </button>
        <span class="muted">{{ formatDateTime(p.captured_at ?? p.uploaded_at) }}</span>
        <span v-if="p.location_text">{{ p.location_text }}</span>
        <span v-if="p.description">{{ p.description }}</span>
        <span
          v-if="p.is_hidden_work"
          class="tag"
        >serviço oculto</span>
        <span
          v-if="p.visible_to_client"
          class="tag tag-ok"
        >visível ao cliente</span>
        <button
          v-if="manage"
          type="button"
          class="link"
          :disabled="!online || toggling.has(p.id)"
          :title="online ? undefined : NEEDS_NETWORK"
          :aria-label="`${p.visible_to_client ? 'Ocultar do cliente' : 'Mostrar ao cliente'}: foto ${photoName(p)}`"
          @click="toggleVisible(p)"
        >
          {{ p.visible_to_client ? 'Ocultar do cliente' : 'Mostrar ao cliente' }}
        </button>
        <button
          v-if="manage && p.has_original"
          type="button"
          class="link"
          :disabled="!online"
          :title="online ? undefined : NEEDS_NETWORK"
          :aria-label="`Original: foto ${photoName(p)}`"
          @click="open(p, 'original')"
        >
          Original
        </button>
      </li>
      <li v-if="photos.length > shown">
        <button
          type="button"
          class="button-secondary"
          @click="showMore"
        >
          Ver mais fotos ({{ photos.length - shown }} restantes)
        </button>
      </li>
    </ul>
    <p
      v-else-if="!loading && !offline"
      class="muted"
    >
      Nenhuma foto deste serviço.
    </p>
  </section>
</template>

<style scoped>
.photos { margin-top: 1.5rem; }
.photo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
  gap: 0.75rem;
  list-style: none;
  padding: 0;
}
.photo-grid li { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.875rem; }
.photo-grid img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border: 1px solid var(--linha); border-radius: var(--raio); }
</style>
