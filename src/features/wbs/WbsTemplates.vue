<script setup lang="ts">
// Modelos de EAP (US-09/11): aplicar um modelo à obra e salvar a EAP da obra como modelo da empresa.
import { computed, ref, watch } from 'vue'
import { errorMessage } from '@/shared/lib/errors'
import { rememberFocus } from '@/shared/lib/focus'
import { trackUnsavedEdits } from '@/shared/lib/unsavedEdits'
import { applyTemplate, archiveTemplate, listTemplates, saveAsTemplate, type TemplateRow, type WbsRow } from './api'

// groups: só grupos ativos na cadeia; hasItems: há itens ativos para salvar; reload: recarrega a EAP na tela;
// offline: sem rede (ou EAP vinda do aparelho), aplicar, salvar e arquivar modelo ficam desabilitados.
const props = defineProps<{
  orgId: string; projectId: string; groups: WbsRow[]; hasItems: boolean; reload: () => Promise<unknown>; offline?: boolean
}>()
const NEEDS_NETWORK = 'Precisa de internet para aplicar, salvar ou arquivar modelo.'

const templates = ref<TemplateRow[]>([])
const applyForm = ref({ templateId: '', parentId: '' })
const saveForm = ref({ name: '', description: '' })
trackUnsavedEdits(() => !!(saveForm.value.name.trim() || saveForm.value.description.trim()))
const busy = ref(false)
const error = ref('')
const notice = ref('')
const selected = computed(() => templates.value.find((t) => t.id === applyForm.value.templateId) ?? null)
let loadRequest = 0
// O aviso fica até a próxima ação ou até a pessoa fechar (WCAG 2.2.1: nada some sozinho).

async function load() {
  const request = ++loadRequest
  error.value = ''
  try {
    const list = await listTemplates(props.orgId)
    if (request !== loadRequest) return
    templates.value = list
    if (!list.some((t) => t.id === applyForm.value.templateId)) applyForm.value.templateId = list[0]?.id ?? ''
  } catch (err) { if (request === loadRequest) error.value = errorMessage(err) }
}

async function act(action: () => Promise<string>) {
  if (props.offline) { error.value = NEEDS_NETWORK; return }
  const back = rememberFocus()
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    notice.value = await action()
  } catch (err) {
    error.value = errorMessage(err)
  } finally { busy.value = false; await back() }
}

function apply() {
  const t = selected.value
  if (!t) return
  return act(async () => {
    const count = await applyTemplate(props.projectId, t.id, applyForm.value.parentId || null)
    const done = `${count} itens incluídos a partir de "${t.name}". Defina os pesos de cada item e revise com o `
      + 'responsável técnico quais serviços exigem inspeção.'
    // A cópia já foi gravada: falha ao recarregar não pode sugerir aplicar de novo.
    try { await props.reload() } catch (err) {
      error.value = `Não foi possível atualizar a tela: ${errorMessage(err)} Recarregue a página antes de aplicar de novo.`
    }
    return done
  })
}

function save() {
  if (!saveForm.value.name.trim()) { error.value = 'Informe o nome do modelo.'; return }
  return act(async () => {
    await saveAsTemplate(props.projectId, saveForm.value.name.trim(), saveForm.value.description)
    const name = saveForm.value.name.trim()
    saveForm.value = { name: '', description: '' }
    await load()
    return `Modelo "${name}" salvo. Itens inativos ficaram de fora.`
  })
}

function archive(t: TemplateRow) {
  if (!window.confirm(`Arquivar o modelo "${t.name}"? Ele deixa de aparecer para aplicar e não há como restaurar pela tela.`)) return
  return act(async () => {
    await archiveTemplate(props.orgId, t.id)
    await load()
    return 'Modelo arquivado.'
  })
}

watch(() => props.orgId, load, { immediate: true })
// Trocar de obra limpa mensagens e o grupo escolhido; grupo que deixou de valer volta para a raiz.
watch(() => props.projectId, () => {
  error.value = ''
  notice.value = ''
  applyForm.value.parentId = ''
})
watch(() => props.groups, (groups) => {
  if (applyForm.value.parentId && !groups.some((g) => g.id === applyForm.value.parentId)) applyForm.value.parentId = ''
})
</script>

<template>
  <section
    class="card-narrow"
    aria-label="Modelos de EAP"
  >
    <h2>Modelos</h2>
    <p
      v-if="error"
      class="error"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="notice"
      class="success notice-row"
      role="status"
    >
      <span>{{ notice }}</span>
      <button
        type="button"
        class="link"
        @click="notice = ''"
      >
        Fechar aviso
      </button>
    </p>

    <form
      :inert="busy || undefined"
      @submit.prevent="apply"
    >
      <h3>Aplicar modelo</h3>
      <p class="hint">
        O sistema só copia a estrutura para esta obra. Mudanças depois na obra não alteram o modelo.
      </p>
      <label class="field">
        Modelo
        <select
          v-model="applyForm.templateId"
          required
        >
          <option
            v-for="t in templates"
            :key="t.id"
            :value="t.id"
          >{{ t.name }}</option>
        </select>
      </label>
      <p
        v-if="selected?.is_demo"
        class="hint"
      >
        Modelo DEMONSTRATIVO, genérico e editável. Não é projeto, especificação nem garantia de conformidade. A escolha
        de itens, pesos, inspeções e obras ocultas, e a conferência com os projetos, continuam com o responsável técnico.
        Itens ocultos: registre foto e verificação antes de cobrir.
      </p>
      <p
        v-else-if="selected?.description"
        class="hint"
      >
        {{ selected.description }}
      </p>
      <label
        v-if="hasItems"
        class="field"
      >
        Incluir em
        <select v-model="applyForm.parentId">
          <option value="">Raiz da obra (depois dos itens atuais)</option>
          <option
            v-for="g in groups"
            :key="g.id"
            :value="g.id"
          >{{ g.name }}</option>
        </select>
      </label>
      <button
        class="button"
        type="submit"
        :disabled="busy || !selected || offline"
        :title="offline ? NEEDS_NETWORK : undefined"
        data-testid="aplicar-template"
      >
        Aplicar
      </button>
    </form>

    <form
      v-if="hasItems"
      :inert="busy || undefined"
      @submit.prevent="save"
    >
      <h3>Salvar esta EAP como modelo</h3>
      <p class="hint">
        Leva grupos, serviços, pesos, unidade, inspeção e obra oculta. Execução, status, datas e visibilidade ao cliente
        ficam só na obra. O modelo fica visível para toda a equipe interna da empresa: não use nomes ou descrições com
        dados do cliente.
      </p>
      <label class="field">
        Nome
        <input
          v-model="saveForm.name"
          maxlength="120"
          required
        >
      </label>
      <label class="field">
        Descrição (opcional)
        <input
          v-model="saveForm.description"
          maxlength="1000"
        >
      </label>
      <button
        class="button-secondary"
        type="submit"
        :disabled="busy || offline"
        :title="offline ? NEEDS_NETWORK : undefined"
      >
        Salvar modelo
      </button>
    </form>

    <ul
      v-if="templates.some((t) => !t.is_demo)"
      class="list"
      aria-label="Modelos da empresa"
    >
      <li
        v-for="t in templates.filter((x) => !x.is_demo)"
        :key="t.id"
      >
        <div class="row-main">
          <strong>{{ t.name }}</strong>
          <span
            v-if="t.description"
            class="row-meta"
          >{{ t.description }}</span>
        </div>
        <div class="row-aside">
          <button
            class="button-secondary"
            type="button"
            :disabled="busy || offline"
            :title="offline ? NEEDS_NETWORK : undefined"
            @click="archive(t)"
          >
            Arquivar
          </button>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
form + form,
form + .list {
  margin-top: 1.5rem;
  padding-top: 1rem;
  border-top: 1px solid var(--linha);
}
</style>
