<script setup lang="ts">
import { ref, watch } from 'vue'
import { errorMessage } from '@/shared/lib/errors'
import { LEAVE_MESSAGE, trackUnsavedEdits, trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import { formatDate } from '@/shared/lib/format'
import PageStamp from '@/shared/ui/PageStamp.vue'
import {
  archiveTemplate, createTemplate, listTemplates, publishTemplate, qualityAccess, saveTemplateDraft, versionsOf,
  type TemplateWithVersions,
} from './api'
import { templateItemsChanged, templateItemsPayload } from './rules'

const props = defineProps<{ orgId: string }>()
const templates = ref<TemplateWithVersions[]>([])
const manager = ref(false)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const newName = ref('')
const newCategory = ref('')
const editingId = ref<string | null>(null)
const rows = ref<{ text: string; required: boolean; requires_photo: boolean }[]>([])
// updated_at do rascunho quando a edição abriu; '-infinity' se não havia rascunho.
const draftBase = ref('-infinity')
const markSaved = trackUnsavedForm(() => rows.value, () => !!editingId.value)
trackUnsavedEdits(() => !!(newName.value.trim() || newCategory.value.trim()))

// Troca de empresa invalida cargas anteriores: resposta atrasada de outra empresa não entra na tela.
// O banco recusa modelo com mais de 100 itens (save_inspection_template_draft: "de 1 a 100 itens").
const MAX_ITEMS = 100
let generation = 0
// A leitura falhou: a lista vazia não quer dizer que não há modelos.
const loadFailed = ref(false)

watch(() => props.orgId, async () => {
  const gen = ++generation
  templates.value = []
  editingId.value = null
  loading.value = true
  loadFailed.value = false
  error.value = ''
  try {
    const who = await qualityAccess(props.orgId)
    const list = await listTemplates(props.orgId)
    if (gen !== generation) return
    manager.value = who.manager
    templates.value = list
  } catch (err) { if (gen === generation) { error.value = errorMessage(err); loadFailed.value = true } }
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
  // A ação já gravou: falha ao recarregar não pode parecer falha da ação (e convidar a repetir).
  const gen = generation
  try {
    const list = await listTemplates(props.orgId)
    if (gen === generation) { templates.value = list; loadFailed.value = false }
    notice.value = done
  } catch {
    notice.value = `${done} A lista não foi atualizada; recarregue a página.`
    // Sem a lista nova, "nenhum modelo" não vale.
    if (gen === generation) loadFailed.value = true
  } finally { busy.value = false }
  return true
}

async function create() {
  if (!newName.value.trim()) { error.value = 'Informe o nome do modelo.'; return }
  // Antes de gravar: o modelo novo abre no lugar do que está em edição.
  if (!mayDiscard()) return
  let id = ''
  if (await run(async () => { id = await createTemplate(props.orgId, newName.value.trim(), newCategory.value.trim()) }, 'Modelo criado.')) {
    newName.value = ''
    newCategory.value = ''
    const t = templates.value.find((x) => x.id === id)
    if (t) show(t)
  }
}

/** Os itens digitados são trabalho longo: nada os troca ou fecha sem perguntar. */
const mayDiscard = () => !markSaved.dirty() || window.confirm(LEAVE_MESSAGE)

function edit(t: TemplateWithVersions) {
  if (t.id !== editingId.value && mayDiscard()) show(t)
}

function close() {
  if (mayDiscard()) editingId.value = null
}

function show(t: TemplateWithVersions) {
  const { draft, published } = versionsOf(t)
  const source = draft ?? published
  rows.value = source?.items.length ? source.items.map((i) => ({ text: i.text, required: i.required, requires_photo: i.requires_photo }))
    : [{ text: '', required: true, requires_photo: false }]
  draftBase.value = draft?.updated_at ?? '-infinity'
  editingId.value = t.id
  markSaved()
}

function move(index: number, delta: number) {
  const target = index + delta
  if (target < 0 || target >= rows.value.length) return
  const list = [...rows.value]
  ;[list[index], list[target]] = [list[target]!, list[index]!]
  rows.value = list
}

/** Devolve se gravou. */
async function saveDraft(t: TemplateWithVersions) {
  const items = templateItemsPayload(rows.value)
  if (!items.length) { error.value = 'Inclua ao menos um item.'; return false }
  if (items.length > MAX_ITEMS) { error.value = `O modelo tem no máximo ${MAX_ITEMS} itens.`; return false }
  if (await run(() => saveTemplateDraft(t.id, items, draftBase.value), 'Rascunho salvo. Publique para usar nas FVS.')) {
    markSaved()
    const fresh = templates.value.find((x) => x.id === t.id)
    if (fresh) draftBase.value = versionsOf(fresh).draft?.updated_at ?? '-infinity'
    return true
  }
  return false
}

async function publish(t: TemplateWithVersions) {
  const draft = versionsOf(t).draft
  // Salva pelo mesmo caminho do botão: se a publicação falhar, a tela já tem a base do que gravou.
  if ((!draft || templateItemsChanged(rows.value, draft.items)) && !await saveDraft(t)) return
  let version = 0
  if (await run(async () => { version = await publishTemplate(t.id) }, 'Modelo publicado.')) {
    notice.value = `Versão ${version} publicada. FVS já concluídas continuam ligadas à versão em que foram feitas.`
    editingId.value = null
  }
}

async function archive(t: TemplateWithVersions) {
  const lost = markSaved.dirty() ? ' Os itens não salvos se perdem.' : ''
  if (!window.confirm(`Arquivar o modelo "${t.name}"? Ele deixa de aparecer para aplicar e não há como restaurar pela tela.${lost}`)) return
  if (await run(() => archiveTemplate(t.id), 'Modelo arquivado.')) editingId.value = null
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
    <PageStamp title="Modelos de FVS" />
    <p>
      Os itens são da empresa e editáveis pelo responsável técnico. O sistema não traz nem confere requisito normativo:
      use como ponto de partida e valide com o RT.
    </p>
    <p>Publicar cria uma versão nova. FVS já feitas não mudam.</p>
    <div role="alert">
      <p
        v-if="error"
        class="error"
      >
        {{ error }}
      </p>
    </div>
    <div role="status">
      <p v-if="notice">
        {{ notice }}
      </p>
      <p v-if="loading">
        Carregando modelos…
      </p>
    </div>
    <template v-if="!loading">
      <p v-if="!templates.length && !loadFailed">
        Nenhum modelo cadastrado.
      </p>
      <ul
        v-else-if="templates.length"
        class="list list-spaced"
      >
        <li
          v-for="t in templates"
          :key="t.id"
        >
          <div class="row-main">
            <strong>{{ t.name }}</strong>
            <span class="row-meta">
              {{ t.service_category || 'Sem categoria' }}
              <template v-if="versionsOf(t).published">
                · versão {{ versionsOf(t).published!.version }} publicada em {{ formatDate(versionsOf(t).published!.published_at) }}
                · {{ versionsOf(t).published!.items.length }} itens
              </template>
            </span>
          </div>
          <div class="row-aside">
            <span
              v-if="t.is_demo"
              class="tag tag-alerta"
            >Sugestão — validar com o RT</span>
            <span
              v-if="t.archived_at"
              class="tag"
            >Arquivado</span>
            <span
              v-else-if="versionsOf(t).draft"
              class="tag"
            >Rascunho em edição</span>
            <button
              v-if="manager && !t.archived_at"
              class="button-secondary"
              type="button"
              :disabled="busy"
              @click="edit(t)"
            >
              Editar itens
            </button>
          </div>
          <form
            v-if="editingId === t.id"
            @submit.prevent="saveDraft(t)"
          >
            <fieldset :disabled="busy">
              <legend>Itens de {{ t.name }}</legend>
              <div
                v-for="(row, index) in rows"
                :key="index"
                class="row-main"
              >
                <label>Item {{ index + 1 }} <input
                  v-model="row.text"
                  maxlength="500"
                ></label>
                <label class="check"><input
                  v-model="row.required"
                  type="checkbox"
                > Obrigatório</label>
                <label class="check"><input
                  v-model="row.requires_photo"
                  type="checkbox"
                > Exige foto</label>
                <button
                  class="button-secondary"
                  type="button"
                  :aria-label="`Subir item ${index + 1}`"
                  @click="move(index, -1)"
                >
                  ↑
                </button>
                <button
                  class="button-secondary"
                  type="button"
                  :aria-label="`Descer item ${index + 1}`"
                  @click="move(index, 1)"
                >
                  ↓
                </button>
                <button
                  class="button-secondary"
                  type="button"
                  @click="rows.splice(index, 1)"
                >
                  Remover
                </button>
              </div>
              <button
                class="button-secondary"
                type="button"
                :disabled="rows.length >= MAX_ITEMS"
                :aria-describedby="rows.length >= MAX_ITEMS ? 'limite-itens' : undefined"
                @click="rows.push({ text: '', required: true, requires_photo: false })"
              >
                Adicionar item
              </button>
              <p
                v-if="rows.length >= MAX_ITEMS"
                id="limite-itens"
                class="hint"
              >
                O modelo tem no máximo {{ MAX_ITEMS }} itens.
              </p>
              <p>Foto obrigatória por item chega com o módulo de fotos da FVS.</p>
              <button>Salvar rascunho</button>
              <button
                v-if="versionsOf(t).draft"
                type="button"
                @click="publish(t)"
              >
                Publicar versão
              </button>
              <button
                class="button-secondary"
                type="button"
                @click="archive(t)"
              >
                Arquivar modelo
              </button>
              <button
                class="button-secondary"
                type="button"
                @click="close"
              >
                Fechar
              </button>
            </fieldset>
          </form>
        </li>
      </ul>
      <form
        v-if="manager"
        @submit.prevent="create"
      >
        <fieldset :disabled="busy">
          <legend>Novo modelo</legend>
          <label>Nome <input
            v-model="newName"
            required
          ></label>
          <label>Categoria do serviço (opcional) <input v-model="newCategory"></label>
          <button>Criar modelo</button>
        </fieldset>
      </form>
    </template>
  </main>
</template>
