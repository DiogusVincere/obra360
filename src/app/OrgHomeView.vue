<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { getOrganization, myPermissions, type MyPermissions } from '@/features/organizations/api'
import { useSessionStore } from '@/features/auth/session'
import { errorMessage } from '@/shared/lib/errors'
import { formatDate, ROLE_LABELS } from '@/shared/lib/format'
import PageStamp from '@/shared/ui/PageStamp.vue'

const props = defineProps<{ orgId: string }>()
const session = useSessionStore()
const org = ref<Awaited<ReturnType<typeof getOrganization>>>(null)
const me = ref<MyPermissions | null>(null)
const error = ref('')
const loaded = ref(false)

const cells = computed(() => [
  { label: 'Razão social', value: org.value?.legal_name || 'Não informada' },
  { label: 'Seu papel', value: me.value ? ROLE_LABELS[me.value.role] ?? me.value.role : '—' },
  { label: 'Hoje', value: formatDate(new Date()) },
])

onMounted(async () => {
  try {
    const uid = session.user?.id
    ;[org.value, me.value] = await Promise.all([
      getOrganization(props.orgId),
      uid ? myPermissions(props.orgId, uid) : Promise.resolve(null),
    ])
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loaded.value = true
  }
})
</script>

<template>
  <main class="page">
    <PageStamp
      :title="org?.name ?? 'Empresa'"
      :cells="cells"
    />
    <p
      v-if="error"
      role="alert"
      class="error"
    >
      {{ error }}
    </p>
    <p
      v-if="loaded && !org && !error"
      role="alert"
      class="warning"
    >
      O acesso a esta empresa está suspenso ou foi encerrado. Fale com o administrador da empresa ou com o suporte da plataforma.
    </p>
    <ul
      v-if="org"
      class="nav-grid"
    >
      <li>
        <RouterLink :to="`/org/${orgId}/membros`">
          <strong>Equipe e clientes</strong>
          <span>Convide pessoas e defina quem pode validar serviços.</span>
        </RouterLink>
      </li>
      <li class="soon">
        <a aria-disabled="true">
          <strong>Obras</strong>
          <span>Cadastro de obras, EAP e registros de campo chegam no próximo módulo.</span>
        </a>
      </li>
    </ul>
  </main>
</template>
