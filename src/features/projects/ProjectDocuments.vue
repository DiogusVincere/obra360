<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { supabase } from '@/services/supabase'
import { errorMessage } from '@/shared/lib/errors'
import { savedButNotReloaded } from '@/shared/lib/reload'
import { trackUnsavedEdits } from '@/shared/lib/unsavedEdits'
import { documentCategories } from './labels'
import { documentStorage } from './storage'
import type { Tables } from '@/shared/types/database'
import { rememberFocus } from '@/shared/lib/focus'

const props = defineProps<{ orgId: string; projectId: string; canEdit: boolean }>()
type Document = Tables<'documents'> & { document_versions: Pick<Tables<'document_versions'>, 'id' | 'version' | 'attachment_id' | 'notes'>[] }
const documents = ref<Document[]>([])
const category = ref<Tables<'documents'>['category']>('other')
const title = ref('')
const notes = ref('')
const visible = ref(false)
const archive = ref(false)
const documentId = ref('')
// Um id por pedido: mudou qualquer campo ou o arquivo, é outro pedido; o reenvio do mesmo formulário repete o id.
const requestId = ref(crypto.randomUUID())
const newRequest = () => { requestId.value = crypto.randomUUID() }
watch([category, title, notes, visible, documentId, () => props.orgId, () => props.projectId], newRequest)
trackUnsavedEdits(() => !!(title.value.trim() || notes.value.trim()))
const fileInput = ref<HTMLInputElement>()
// Escolher de novo o mesmo arquivo (a resposta do envio se perdeu) repete o pedido: id novo criaria outro documento.
let pickedFile = ''
function pickFile() {
  const file = fileInput.value?.files?.[0]
  // Seleção cancelada esvazia o campo: não conta como troca, para o mesmo arquivo escolhido depois repetir o pedido.
  if (!file) return
  const key = `${file.name}|${file.size}|${file.lastModified}`
  if (key !== pickedFile) newRequest()
  pickedFile = key
}
const busy = ref(false)
const error = ref('')
const displayed = computed(() => documents.value.filter((doc) => !!doc.archived_at === archive.value))

async function load() {
  const { data, error } = await supabase.from('documents').select('*, document_versions!document_versions_document_fk(id, version, attachment_id, notes)')
    .eq('organization_id', props.orgId).eq('project_id', props.projectId).order('title')
  if (error) throw error
  documents.value = data
}

// A gravação já aconteceu: se só a releitura falhar, o aviso diz que gravou (repetir o envio criaria outro documento).
const reread = (done: string) => load().catch(() => { error.value = savedButNotReloaded(done) })

async function action(run: () => Promise<void>) {
  const back = rememberFocus()
  busy.value = true
  error.value = ''
  try { await run() }
  catch (err) { error.value = errorMessage(err) }
  finally { busy.value = false; await back() }
}

function upload() {
  return action(async () => {
    const file = fileInput.value?.files?.[0]
    if (!file) throw new Error('Selecione um PDF.')
    const target = documentId.value ? { documentId: documentId.value } : { title: title.value, category: category.value, visible: visible.value }
    try {
      await documentStorage.put({ ...target, file, orgId: props.orgId, projectId: props.projectId, notes: notes.value, requestId: requestId.value })
    } catch (err) {
      // O servidor recusou o mesmo pedido com outro arquivo: a próxima tentativa é um pedido novo e grava o arquivo atual.
      if (err instanceof Error && err.message.startsWith('O arquivo mudou depois do primeiro envio')) {
        newRequest()
        const sentAsNew = !documentId.value
        const typedTitle = title.value.trim()
        // O primeiro envio foi gravado: a lista é relida para o documento aparecer. Se a leitura falhar, vale a mensagem original.
        const reloaded = await load().then(() => true, () => false)
        // Quem enviou como "Criar documento" e manda de novo cria um segundo documento com o mesmo título; a escolha é dela.
        if (reloaded && sentAsNew) {
          throw new Error(`O arquivo mudou depois do primeiro envio. O primeiro envio foi gravado. Para trocar o arquivo, escolha "Nova versão de ${typedTitle}" em "Documento" e envie de novo.`, { cause: err })
        }
      }
      throw err
    }
    newRequest()
    pickedFile = ''
    if (fileInput.value) fileInput.value.value = ''
    title.value = ''
    notes.value = ''
    documentId.value = ''
    visible.value = false
    await reread('O PDF foi gravado.')
  })
}

function update(doc: Document, changes: { archived_at: string | null }) {
  return action(async () => {
    const { error } = await supabase.from('documents').update(changes).eq('organization_id', props.orgId)
      .eq('project_id', props.projectId).eq('id', doc.id).select('id').single()
    if (error) throw error
    await reread('Alteração gravada.')
  })
}

function publish(doc: Document, versionId?: string) {
  return action(async () => {
    const { error } = await supabase.rpc('set_project_document_publication', {
      p_document: doc.id, p_version: versionId,
    })
    if (error) throw error
    await reread('Publicação gravada.')
  })
}

function download(id: string) {
  return action(async () => { window.location.assign(await documentStorage.getSignedUrl(id)) })
}

watch([() => props.orgId, () => props.projectId], () => action(load), { immediate: true })
</script>

<template>
  <section>
    <h2>Documentos</h2>
    <p
      v-if="error"
      class="error"
      role="alert"
    >
      {{ error }}
    </p>
    <label><input
      v-model="archive"
      type="checkbox"
    > Mostrar arquivados</label>
    <p v-if="!displayed.length && !busy">
      Nenhum documento encontrado.
    </p>
    <article
      v-for="doc in displayed"
      :key="doc.id"
    >
      <h3>{{ doc.title }}</h3>
      <p class="row-meta">
        {{ documentCategories[doc.category] }}
        <span
          class="tag"
          :class="{ 'tag-ok': doc.visible_to_client && !doc.archived_at }"
        >{{ doc.archived_at ? 'Arquivado' : doc.visible_to_client ? 'Visível ao cliente' : 'Interno' }}</span>
      </p>
      <ul class="list">
        <li
          v-for="version in [...doc.document_versions].sort((a, b) => b.version - a.version)"
          :key="version.id"
        >
          <div class="row-main">
            <strong>Versão {{ version.version }}</strong>
            <span
              v-if="version.notes"
              class="row-meta"
            >{{ version.notes }}</span>
            <span
              v-if="doc.published_version_id === version.id && !doc.archived_at"
              class="tag tag-ok"
            >Publicada</span>
          </div>
          <button
            v-if="canEdit && !doc.archived_at && doc.published_version_id !== version.id"
            class="button-secondary"
            type="button"
            :disabled="busy"
            @click="publish(doc, version.id)"
          >
            Publicar versão {{ version.version }}
          </button>
          <button
            class="button-secondary"
            type="button"
            :disabled="busy"
            @click="download(version.attachment_id)"
          >
            Baixar versão {{ version.version }}
          </button>
        </li>
      </ul>
      <div
        v-if="canEdit"
        class="actions"
      >
        <button
          v-if="!doc.archived_at && doc.visible_to_client"
          class="button-secondary"
          type="button"
          :disabled="busy"
          @click="publish(doc)"
        >
          Despublicar documento
        </button>
        <button
          class="button-secondary"
          type="button"
          :disabled="busy"
          @click="update(doc, { archived_at: doc.archived_at ? null : new Date().toISOString() })"
        >
          {{ doc.archived_at ? 'Restaurar documento' : 'Arquivar documento' }}
        </button>
      </div>
    </article>
    <form
      v-if="canEdit"
      :inert="busy || undefined"
      @submit.prevent="upload"
    >
      <h3>Enviar PDF</h3>
      <label>Documento
        <select v-model="documentId">
          <option value="">Criar documento</option>
          <option
            v-for="doc in documents.filter((item) => !item.archived_at)"
            :key="doc.id"
            :value="doc.id"
          >Nova versão de {{ doc.title }}</option>
        </select>
      </label>
      <template v-if="!documentId">
        <label>Título <input
          v-model="title"
          required
          maxlength="240"
        ></label>
        <label>Categoria <select v-model="category"><option
          v-for="(label, value) in documentCategories"
          :key="value"
          :value="value"
        >{{ label }}</option></select></label>
        <label><input
          v-model="visible"
          type="checkbox"
        > Publicar a primeira versão ao enviar</label>
      </template>
      <label>Observações internas <textarea
        v-model="notes"
        maxlength="2000"
      /></label>
      <p>O cliente acessa somente a versão publicada.</p>
      <label>Arquivo PDF <input
        ref="fileInput"
        type="file"
        accept="application/pdf,.pdf"
        required
        @change="pickFile"
      ></label>
      <button :disabled="busy">
        Enviar PDF
      </button>
    </form>
  </section>
</template>
