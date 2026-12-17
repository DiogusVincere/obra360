<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { startOfflineQueue } from '@/features/offline/lazy'
import { myMemberships } from '@/features/organizations/api'
import { useSessionStore } from '@/features/auth/session'
import { errorMessage } from '@/shared/lib/errors'
import { ROLE_LABELS } from '@/shared/lib/format'
import PageStamp from '@/shared/ui/PageStamp.vue'

const router = useRouter()
const session = useSessionStore()
const orgs = ref<Awaited<ReturnType<typeof myMemberships>>>([])
const loading = ref(true)

const error = ref('')

async function load() {
  loading.value = true
  error.value = ''
  try {
    const uid = session.user?.id
    orgs.value = uid ? await myMemberships(uid) : []
  } catch (e) {
    error.value = errorMessage(e)
    return
  } finally {
    loading.value = false
  }
  if (orgs.value.length > 0 && orgs.value.every((m) => m.role === 'client')) {
    await router.replace('/portal/obras')
    return
  }
  if (orgs.value.length > 0) void startOfflineQueue().catch(() => undefined)
  const only = orgs.value[0]
  if (orgs.value.length === 1 && only) await router.replace(`/org/${only.organization_id}`)
}
onMounted(load)
</script>

<template>
  <main class="card">
    <p
      v-if="loading"
      class="loading"
      role="status"
    >
      Carregando suas empresas…
    </p>
    <template v-else-if="error">
      <PageStamp title="Não foi possível carregar suas empresas" />
      <p
        class="error"
        role="alert"
      >
        {{ error }}
      </p>
      <div class="actions">
        <button
          type="button"
          @click="load"
        >
          Tentar novamente
        </button>
      </div>
    </template>
    <template v-else-if="orgs.length === 0">
      <PageStamp
        title="Comece pela sua empresa"
        subtitle="Cadastre a construtora ou escritório. Depois você convida a equipe e os clientes."
      />
      <div class="actions">
        <RouterLink
          to="/criar-empresa"
          class="button"
        >
          Criar empresa
        </RouterLink>
      </div>
      <p class="muted after-actions">
        Foi convidado por alguém? Abra o link do convite que você recebeu.
      </p>
    </template>
    <template v-else>
      <PageStamp
        title="Suas empresas"
        subtitle="Escolha onde quer trabalhar agora."
      />
      <ul class="list">
        <li
          v-for="m in orgs"
          :key="m.id"
        >
          <RouterLink
            :to="`/org/${m.organization_id}`"
            class="list-link row-main"
          >
            <strong>{{ m.organizations?.name ?? 'Empresa indisponível' }}</strong>
            <span
              v-if="!m.organizations"
              class="tag tag-alerta"
            >Acesso suspenso</span>
            <span
              v-else
              class="tag"
            >{{ ROLE_LABELS[m.role] }}</span>
          </RouterLink>
        </li>
      </ul>
    </template>
  </main>
</template>
