<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue'
import { supabase } from '@/services/supabase'
import { errorMessage } from '@/shared/lib/errors'
import type { Tables } from '@/shared/types/database'
import { workspaceAccess } from './access'
import { projectStatuses } from './labels'
import ProjectAlerts from './ProjectAlerts.vue'

const props = defineProps<{ orgId: string }>()
const pageSize = 20
const projects = shallowRef<Tables<'projects'>[]>([])
const indicators = ref<Tables<'project_indicators'>[]>([])
const page = ref(0)
const count = ref(0)
const name = ref('')
const query = ref('')
const archived = ref(false)
const loading = ref(false)
const staff = ref(false)
const canEdit = ref(false)
const error = ref('')
// "Tentar de novo": a leitura falhou (rede fraca) e a lista vazia não pode passar por "sem obras".
const retry = ref(0)
let loadRequest = 0

watch(() => props.orgId, () => { projects.value = []; indicators.value = []; page.value = 0 })
watch([() => props.orgId, page, query, archived, retry], async () => {
  const request = ++loadRequest
  loading.value = true
  error.value = ''
  try {
    const access = await workspaceAccess(props.orgId)
    if (request !== loadRequest) return
    staff.value = access.staff
    canEdit.value = access.edit
    if (!access.staff) return

    let list = supabase.from('projects').select('*', { count: 'exact' }).eq('organization_id', props.orgId)
    list = archived.value
      ? list.or('archived_at.not.is.null,status.eq.archived')
      : list.is('archived_at', null).neq('status', 'archived')
    if (query.value) list = list.ilike('name', `%${query.value}%`)
    const result = await list.order('name').order('id').range(page.value * pageSize, (page.value + 1) * pageSize - 1)
    if (request !== loadRequest) return
    if (result.error) throw result.error
    projects.value = result.data
    count.value = result.count ?? 0
    indicators.value = []
    if (result.data.length) {
      const alerts = await supabase.from('project_indicators').select('*').eq('organization_id', props.orgId)
        .in('project_id', result.data.map(({ id }) => id))
      if (request !== loadRequest) return
      if (alerts.error) throw alerts.error
      indicators.value = alerts.data
    }
  } catch (err) {
    if (request === loadRequest) error.value = errorMessage(err)
  } finally {
    if (request === loadRequest) loading.value = false
  }
}, { immediate: true })
</script>

<template>
  <section
    v-if="staff"
    aria-labelledby="projects-title"
  >
    <h2 id="projects-title">
      Obras
    </h2>
    <nav
      class="actions"
      aria-label="Cadastros"
    >
      <RouterLink
        v-if="canEdit"
        class="button"
        :to="`/org/${orgId}/obras/nova`"
      >Nova obra</RouterLink>
      <RouterLink
        v-if="canEdit"
        class="button button-secondary"
        :to="`/org/${orgId}/clientes`"
      >Clientes</RouterLink>
    </nav>
    <form @submit.prevent="page = 0; query = name.trim()">
      <label>Buscar obra por nome <input
        v-model="name"
        type="search"
      ></label>
      <button>Buscar</button>
      <label class="check"><input
        v-model="archived"
        type="checkbox"
        @change="page = 0"
      > Mostrar arquivadas</label>
    </form>
    <div role="status">
      <p v-if="loading">
        Carregando obras…
      </p>
      <p v-else-if="!projects.length && !error">
        Nenhuma obra encontrada.
      </p>
    </div>
    <ul
      v-if="!loading && projects.length"
      class="list list-spaced"
    >
      <li
        v-for="project in projects"
        :key="project.id"
      >
        <div class="row-main">
          <RouterLink
            class="project-link"
            :to="`/org/${orgId}/obras/${project.id}`"
          >
            <strong>{{ project.name }}</strong>
          </RouterLink>
          <span class="row-meta">{{ project.code }}</span>
          <ProjectAlerts :indicators="indicators.find((alert) => alert.project_id === project.id)" />
        </div>
        <div class="row-aside">
          <span
            class="tag"
            :class="{ 'tag-ok': !project.archived_at && project.status === 'completed', 'tag-alerta': !project.archived_at && project.status === 'suspended' }"
          >{{ project.archived_at ? 'Arquivada' : projectStatuses[project.status] }}</span>
        </div>
      </li>
    </ul>
    <nav
      v-if="page || count > pageSize"
      class="actions"
      aria-label="Páginas de obras"
    >
      <button
        class="button-secondary"
        :disabled="page === 0 || loading"
        @click="page--"
      >
        Anterior
      </button>
      <span role="status"> Página {{ page + 1 }} </span>
      <button
        class="button-secondary"
        :disabled="(page + 1) * pageSize >= count || loading"
        @click="page++"
      >
        Próxima
      </button>
    </nav>
  </section>
  <div role="alert">
    <p
      v-if="error"
      class="error"
    >
      {{ error }}
    </p>
  </div>
  <div
    v-if="error && !loading"
    class="actions"
  >
    <button
      type="button"
      @click="retry++"
    >
      Tentar de novo
    </button>
  </div>
</template>

<style scoped>
/* Alvo de toque no canteiro: a linha inteira da coluna, com pelo menos 44 px de altura. */
.project-link {
  display: flex;
  align-items: center;
  min-height: 44px;
  width: 100%;
}
</style>
