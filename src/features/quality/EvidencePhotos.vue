<script lang="ts">
// Blocos do mesmo serviço (itens da FVS) montados juntos dividem a mesma consulta.
const pending = new Map<string, Promise<ServicePhoto[]>>()
</script>

<script setup lang="ts">
// Evidência da FVS ou da NC: escolhe, entre as fotos já enviadas do serviço (módulo 4b), quais entram no registro.
// Foto nova sai pelo botão de foto do serviço (fila offline) e aparece na lista depois do envio.
import { computed, ref, watch } from 'vue'
import { errorMessage } from '@/shared/lib/errors'
import { formatDateTime } from '@/shared/lib/format'
import PhotoButton from '@/features/photos/PhotoButton.vue'
import { listServicePhotos, photoStorage, type ServicePhoto } from '@/features/photos/api'
import type { CaptureStatus } from '@/features/photos/useCapture'

const props = defineProps<{
  orgId: string
  projectId: string
  nodeId: string
  nodeName: string
  label: string
  selected: string[]
  editable: boolean
  removable: boolean
  hiddenWork?: boolean
}>()
const emit = defineEmits<{ add: [string]; remove: [string]; status: [CaptureStatus] }>()

const picking = ref(false)
const options = ref<ServicePhoto[]>([])
const thumbs = ref(new Map<string, string>())
const problem = ref('')
/** Data de cada foto do serviço; a seleção continua vindo de quem chama (na FVS concluída, o registro dela). */
const dates = ref(new Map<string, string>())
const ordered = computed(() => [...props.selected].sort((a, b) =>
  Date.parse(dates.value.get(a) ?? '') - Date.parse(dates.value.get(b) ?? '') || 0))

async function loadPhotos() {
  const node = props.nodeId
  let request = pending.get(node)
  if (!request) {
    request = listServicePhotos(node).finally(() => pending.delete(node))
    pending.set(node, request)
  }
  const sent = (await request).filter((p) => p.uploaded_at)
  for (const p of sent) dates.value.set(p.id, (p.captured_at ?? p.uploaded_at) as string)
  return sent
}

async function thumb(id: string) {
  if (thumbs.value.has(id)) return
  const url = await photoStorage.getSignedUrl(id, 'thumb').catch(() => null)
  if (url) thumbs.value = new Map(thumbs.value).set(id, url)
}
// Pela lista em texto: quem chama entrega um array novo a cada desenho.
watch(() => [props.nodeId, ...props.selected].join(), () => {
  for (const id of props.selected) void thumb(id)
  // Sem a data (rede, permissão), a foto aparece mesmo assim.
  if (props.selected.some((id) => !dates.value.has(id))) loadPhotos().catch(() => undefined)
}, { immediate: true })

async function togglePicker() {
  if (picking.value) { picking.value = false; return }
  picking.value = true
  problem.value = ''
  try {
    options.value = await loadPhotos()
    for (const p of options.value) void thumb(p.id)
  } catch (err) {
    problem.value = errorMessage(err)
  }
}
</script>

<template>
  <div class="evidence">
    <p class="row-meta">
      {{ label }}: {{ selected.length ? `${selected.length} foto(s)` : 'nenhuma foto' }}
    </p>
    <ul
      v-if="selected.length"
      class="photo-grid"
    >
      <li
        v-for="(id, position) in ordered"
        :key="id"
      >
        <img
          v-if="thumbs.get(id)"
          :src="thumbs.get(id)"
          :alt="dates.has(id) ? `Foto anexada de ${formatDateTime(dates.get(id))}` : 'Foto anexada'"
        >
        <span
          v-if="dates.has(id)"
          class="muted"
        >{{ formatDateTime(dates.get(id)) }}</span>
        <button
          v-if="editable && removable"
          type="button"
          class="button-secondary"
          :aria-label="dates.has(id) ? `Retirar foto ${position + 1}, de ${formatDateTime(dates.get(id))}` : `Retirar foto ${position + 1}`"
          @click="emit('remove', id)"
        >
          Retirar
        </button>
      </li>
    </ul>
    <template v-if="editable">
      <PhotoButton
        :org-id="orgId"
        :project-id="projectId"
        :node-id="nodeId"
        :node-name="nodeName"
        :hidden-work="hiddenWork"
        @status="emit('status', $event)"
      />
      <button
        type="button"
        class="button-secondary"
        :aria-expanded="picking"
        @click="togglePicker"
      >
        {{ picking ? 'Fechar fotos do serviço' : 'Escolher foto do serviço' }}
      </button>
      <p
        v-if="problem"
        role="alert"
      >
        {{ problem }}
      </p>
      <ul
        v-if="picking"
        class="photo-grid"
      >
        <li v-if="!options.length">
          Nenhuma foto enviada deste serviço ainda. Foto tirada agora aparece aqui depois do envio.
        </li>
        <li
          v-for="p in options"
          :key="p.id"
        >
          <button
            type="button"
            class="link"
            :disabled="selected.includes(p.id)"
            :aria-label="`Anexar foto de ${formatDateTime(p.captured_at ?? p.uploaded_at)}`"
            @click="emit('add', p.id)"
          >
            <img
              v-if="thumbs.get(p.id)"
              :src="thumbs.get(p.id)"
              alt=""
            >
            <span v-else>Anexar</span>
          </button>
          <span class="muted">{{ selected.includes(p.id) ? 'anexada' : formatDateTime(p.captured_at ?? p.uploaded_at) }}</span>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.evidence { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
.evidence > .row-meta, .evidence > .photo-grid, .evidence > p { flex-basis: 100%; }
.photo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr));
  gap: 0.5rem;
  list-style: none;
  padding: 0;
  margin: 0;
}
.photo-grid li { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.875rem; }
.photo-grid img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border: 1px solid var(--linha); border-radius: var(--raio); }
</style>
