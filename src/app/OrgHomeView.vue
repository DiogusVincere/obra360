<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { getOrganization, myPermissions, type MyPermissions } from '@/features/organizations/api'
import { useSessionStore } from '@/features/auth/session'
import { allPreferRefusal, classifyFailure } from '@/features/offline/errors'
import { startOfflineQueue } from '@/features/offline/lazy'
import { ReadOnlyError, readOnlyOffline } from '@/features/offline/readOnlyMode'
import { errorMessage } from '@/shared/lib/errors'
import { formatDate, ROLE_LABELS } from '@/shared/lib/format'
import PageStamp from '@/shared/ui/PageStamp.vue'
import ProjectsList from '@/features/projects/ProjectsList.vue'
import SavedProjects from '@/features/offline/SavedProjects.vue'

const props = defineProps<{ orgId: string }>()
const router = useRouter()
const session = useSessionStore()
const org = ref<Awaited<ReturnType<typeof getOrganization>>>(null)
const me = ref<MyPermissions | null>(null)
const error = ref('')
const loaded = ref(false)
// Falha de rede (nunca recusa): oferece as obras desta empresa guardadas no aparelho.
const noAnswer = ref(false)

const cells = computed(() => [
  { label: 'Razão social', value: org.value?.legal_name || 'Não informada' },
  { label: 'Seu papel', value: me.value ? ROLE_LABELS[me.value.role] ?? me.value.role : '—' },
  { label: 'Hoje', value: formatDate(new Date()) },
])

async function load() {
  loaded.value = false
  error.value = ''
  try {
    if (readOnlyOffline.value) throw new ReadOnlyError()
    const uid = session.user?.id
    // Recusa de uma consulta vence a falha de rede da outra: acesso revogado não mostra a lista guardada.
    ;[org.value, me.value] = await allPreferRefusal([
      getOrganization(props.orgId, false),
      uid ? myPermissions(props.orgId, uid, false) : Promise.resolve(null),
    ])
    if (me.value?.role === 'client') {
      await router.replace('/portal/obras')
      return
    }
    if (me.value) void startOfflineQueue().catch(() => undefined)
  } catch (e) {
    noAnswer.value = readOnlyOffline.value || classifyFailure(e) === 'network'
    error.value = errorMessage(e)
  } finally {
    loaded.value = true
  }
}
onMounted(load)
</script>

<template>
  <main
    v-if="error"
    class="page"
  >
    <PageStamp title="Não foi possível carregar a empresa" />
    <p
      role="alert"
      class="error"
    >
      {{ error }}
    </p>
    <SavedProjects
      v-if="noAnswer"
      :org-id="orgId"
    />
    <div class="actions">
      <button
        type="button"
        @click="load"
      >
        Tentar novamente
      </button>
    </div>
  </main>
  <main
    v-else
    class="page"
  >
    <!-- Razão social e papel só depois de a empresa chegar: antes disso, pareceriam dados vazios. -->
    <PageStamp
      :title="org?.name ?? 'Empresa'"
      :cells="org ? cells : []"
    />
    <p
      v-if="!loaded"
      class="loading"
      role="status"
    >
      Carregando a empresa…
    </p>
    <p
      v-else-if="!org"
      role="alert"
      class="warning"
    >
      Você não tem acesso a esta empresa: ela pode estar suspensa ou encerrada, ou o seu vínculo pode ter sido retirado. Fale com o administrador da empresa ou com o suporte da plataforma.
    </p>
    <ul
      v-if="org && me?.role !== 'collaborator'"
      class="nav-grid"
    >
      <li>
        <RouterLink :to="`/org/${orgId}/membros`">
          <strong>Equipe e clientes</strong>
          <span>Convide pessoas e defina quem pode validar serviços.</span>
        </RouterLink>
      </li>
      <li v-if="me?.role === 'admin'">
        <RouterLink :to="`/org/${orgId}/empresa`">
          <strong>Dados da empresa</strong>
          <span>Corrija a razão social e o CNPJ.</span>
        </RouterLink>
      </li>
      <li v-if="me?.role === 'admin'">
        <RouterLink :to="`/org/${orgId}/exportar-dados`">
          <strong>Exportar dados</strong>
          <span>Baixe uma cópia completa dos dados e arquivos da empresa.</span>
        </RouterLink>
      </li>
    </ul>
    <ProjectsList
      v-if="org"
      :org-id="orgId"
    />
  </main>
</template>
