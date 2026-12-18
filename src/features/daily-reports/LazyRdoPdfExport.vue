<script setup lang="ts">
// Exportação em PDF carregada sob demanda (limite de tamanho da tela do RDO). Carregamento próprio porque o
// defineAsyncComponent não tenta de novo: se o arquivo não baixar, o RDO segue normal e a pessoa pode repetir.
import { onMounted, ref, shallowRef, type Component } from 'vue'

const props = withDefaults(defineProps<{
  orgId: string
  projectId: string
  date: string
  online: boolean
  loader?: () => Promise<{ default: Component }>
}>(), { loader: () => import('./RdoPdfExport.vue') })

const view = shallowRef<Component | null>(null)
const failed = ref(false)

async function load() {
  failed.value = false
  try {
    view.value = (await props.loader()).default
  } catch {
    failed.value = true
  }
}
onMounted(load)
</script>

<template>
  <component
    :is="view"
    v-if="view"
    :org-id="orgId"
    :project-id="projectId"
    :date="date"
    :online="online"
  />
  <div
    v-else-if="failed"
    role="alert"
  >
    <p>Não foi possível carregar a exportação em PDF. O RDO continua funcionando. Se repetir, salve o rascunho e recarregue a página.</p>
    <button
      type="button"
      class="button-secondary"
      @click="load"
    >
      Tentar novamente
    </button>
  </div>
</template>
