<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { myMemberships } from '@/features/organizations/api'
import { useSessionStore } from '@/features/auth/session'
import { ROLE_LABELS } from '@/shared/lib/format'

const router = useRouter()
const session = useSessionStore()
const orgs = ref<Awaited<ReturnType<typeof myMemberships>>>([])
const loading = ref(true)

onMounted(async () => {
  const uid = session.user?.id
  orgs.value = uid ? await myMemberships(uid) : []
  loading.value = false
  const only = orgs.value[0]
  if (orgs.value.length === 1 && only) await router.replace(`/org/${only.organization_id}`)
})
</script>

<template>
  <main class="card">
    <p v-if="loading">
      Carregando…
    </p>
    <template v-else-if="orgs.length === 0">
      <h1>Bem-vindo(a)</h1>
      <p>Você ainda não participa de nenhuma empresa.</p>
      <RouterLink
        to="/criar-empresa"
        class="button"
      >
        Criar minha empresa
      </RouterLink>
      <p>Recebeu um convite? Abra o link do convite.</p>
    </template>
    <template v-else>
      <h1>Suas empresas</h1>
      <ul class="list">
        <li
          v-for="m in orgs"
          :key="m.id"
        >
          <RouterLink :to="`/org/${m.organization_id}`">
            {{ m.organizations?.name }}
          </RouterLink> — {{ ROLE_LABELS[m.role] }}
        </li>
      </ul>
    </template>
  </main>
</template>
