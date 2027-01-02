<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { listPortalDocuments, type PortalDocumentItem } from './api'
import { portalLoadError, withTimeout } from './loadError'
import { PORTAL_PROJECT_KEY } from './context'
import { documentCategoryLabel, formatTimestampDate, type DocumentCategory } from './labels'
import { portalStorage, safePdfFilename } from './storage'

const ctx = inject(PORTAL_PROJECT_KEY)
if (!ctx) throw new Error('PortalDocumentsView exige PortalProjectLayout')

const project = ctx.project
const documents = ref<PortalDocumentItem[]>([])
const selectedCategory = ref<DocumentCategory | 'all'>('all')
const loading = ref(true)
const error = ref('')
const downloadError = ref('')
const downloadingId = ref<string | null>(null)
let loadSeq = 0

const availableCategories = computed(() => {
  const unique = new Set(documents.value.map((doc) => doc.category))
  return Array.from(unique)
})

// Lista relida sem a categoria escolhida: os filtros podem sumir (uma categoria só) e a tela ficaria vazia sem saída.
watch(availableCategories, (categories) => {
  if (selectedCategory.value !== 'all' && !categories.includes(selectedCategory.value)) selectedCategory.value = 'all'
})

const visibleDocuments = computed(() =>
  selectedCategory.value === 'all'
    ? documents.value
    : documents.value.filter((doc) => doc.category === selectedCategory.value),
)

/** Devolve a lista lida e o número da consulta, mesmo quando outra mais nova já a substituiu na tela. */
async function fetchDocuments(): Promise<{ list: PortalDocumentItem[] | null; req: number }> {
  const projectId = project.value?.project_id
  if (!projectId) return { list: null, req: loadSeq }
  const req = ++loadSeq
  loading.value = true
  error.value = ''
  downloadError.value = ''
  try {
    const list = await withTimeout(listPortalDocuments(projectId))
    if (req !== loadSeq) return { list, req }
    documents.value = list
    return { list, req }
  } catch (e) {
    if (req !== loadSeq) return { list: null, req }
    error.value = portalLoadError(e, 'os documentos')
    return { list: null, req }
  } finally {
    if (req === loadSeq) loading.value = false
  }
}

// O layout recarrega `project` ao trocar de aba e ao voltar à aba do navegador: a lista acompanha.
watch(
  project,
  (current, previous) => {
    if (current?.project_id !== previous?.project_id) selectedCategory.value = 'all'
    if (current?.project_id) void fetchDocuments()
  },
  { immediate: true },
)

async function downloadDocument(doc: PortalDocumentItem) {
  if (downloadingId.value) return
  downloadingId.value = doc.attachment_id
  downloadError.value = ''
  try {
    const blob = await portalStorage.downloadDocumentPdf(doc.attachment_id)
    const objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = safePdfFilename(doc.title, doc.version)
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Não foi possível baixar o documento agora. Tente novamente.'
    // Versão nova publicada ou documento retirado com a lista aberta: o servidor recusa a versão antiga.
    const { list, req } = await fetchDocuments()
    // Outra consulta (volta à aba) tomou a frente: a lista dela vale. Só se ela já terminou e falhou, vale a lida aqui.
    if (list && req !== loadSeq && !loading.value && error.value) {
      ++loadSeq
      documents.value = list
      loading.value = false
      error.value = ''
    }
    // A lista da tela já é a que vale (a lida aqui, a mais nova ou, se as duas falharam, a anterior).
    const stillListed = documents.value.some((d) => d.attachment_id === doc.attachment_id)
    downloadError.value = stillListed
      ? message
      : `"${doc.title}" mudou desde que a lista foi aberta (nova versão ou retirado pelo responsável técnico). `
        + 'A lista foi atualizada: baixe a versão que aparece agora.'
  } finally {
    downloadingId.value = null
  }
}
</script>

<template>
  <section
    v-if="project"
    aria-labelledby="portal-docs-title"
  >
    <h1
      id="portal-docs-title"
      class="portal-page-title"
    >
      Documentos da obra
    </h1>
    <p class="portal-page-lead">
      Somente os documentos e versões liberados pelo responsável técnico ficam disponíveis aqui para consulta.
    </p>

    <div class="portal-alert portal-alert--info">
      <strong>Sobre ART / RRT / TRT:</strong> o sistema apenas organiza a cópia do documento para sua consulta. A
      emissão e a baixa oficiais são realizadas pelo profissional no conselho de classe (CREA, CAU ou CFT).
    </div>

    <div
      v-if="availableCategories.length > 1"
      class="portal-chips-row"
      role="group"
      aria-label="Filtrar documentos por categoria"
    >
      <button
        type="button"
        class="portal-chip"
        :aria-pressed="selectedCategory === 'all'"
        @click="selectedCategory = 'all'"
      >
        Todos
      </button>
      <button
        v-for="cat in availableCategories"
        :key="cat"
        type="button"
        class="portal-chip"
        :aria-pressed="selectedCategory === cat"
        @click="selectedCategory = cat"
      >
        {{ documentCategoryLabel(cat) }}
      </button>
    </div>

    <p
      v-if="downloadError"
      class="portal-alert portal-alert--error action-result"
      role="alert"
    >
      {{ downloadError }}
    </p>

    <div
      v-if="error"
      class="portal-card"
    >
      <p
        class="portal-alert portal-alert--error"
        role="alert"
        style="margin-top: 0"
      >
        {{ error }}
      </p>
      <button
        type="button"
        class="portal-btn-primary"
        @click="fetchDocuments"
      >
        Tentar novamente
      </button>
    </div>

    <div
      v-else-if="loading"
      class="portal-card"
      role="status"
    >
      <p
        class="portal-meta"
        style="margin: 0"
      >
        Carregando documentos disponibilizados…
      </p>
    </div>

    <div
      v-else-if="visibleDocuments.length === 0"
      class="portal-card"
    >
      <p
        class="portal-meta"
        style="margin: 0"
      >
        Nenhum documento foi disponibilizado nesta obra até o momento.
      </p>
    </div>

    <div
      v-else
      class="portal-card"
    >
      <div
        v-for="doc in visibleDocuments"
        :key="doc.document_id"
        class="portal-doc-item"
      >
        <div class="portal-doc-info">
          <span class="portal-meta">
            {{ documentCategoryLabel(doc.category) }} · Versão v{{ doc.version }}
          </span>
          <strong>{{ doc.title }}</strong>
          <span class="portal-meta">
            Disponibilizado em {{ formatTimestampDate(doc.published_at) }}
          </span>
        </div>
        <button
          type="button"
          class="portal-btn-secondary"
          :disabled="downloadingId !== null"
          @click="downloadDocument(doc)"
        >
          {{ downloadingId === doc.attachment_id ? 'Baixando…' : 'Baixar PDF' }}
        </button>
      </div>
    </div>
  </section>
</template>
