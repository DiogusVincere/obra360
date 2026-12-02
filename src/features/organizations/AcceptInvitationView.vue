<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import LegalAcceptance from './LegalAcceptance.vue'
import { acceptInvitation, getInvitation } from './api'
import { useSessionStore } from '@/features/auth/session'
import { errorMessage } from '@/shared/lib/errors'
import { ROLE_LABELS } from '@/shared/lib/format'

const props = defineProps<{ token: string }>()
const router = useRouter()
const session = useSessionStore()
const info = ref<Awaited<ReturnType<typeof getInvitation>>>(null)
const documentIds = ref<string[] | null>(null)
const error = ref('')
const loading = ref(true)

const STATUS: Record<string, string> = {
  used: 'Este convite já foi utilizado.',
  expired: 'Este convite expirou. Peça um novo a quem convidou você.',
  revoked: 'Este convite foi cancelado.',
}

onMounted(async () => {
  try {
    info.value = await getInvitation(props.token)
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
})

async function accept() {
  if (!documentIds.value) return
  error.value = ''
  try {
    const orgId = await acceptInvitation(props.token, documentIds.value)
    await router.replace(`/org/${orgId}`)
  } catch (e) {
    error.value = errorMessage(e)
  }
}
</script>

<template>
  <main class="card">
    <p v-if="loading">
      Carregando…
    </p>
    <p
      v-else-if="!info"
      role="alert"
      class="error"
    >
      Convite não encontrado.
    </p>
    <p
      v-else-if="info.status !== 'valid'"
      role="alert"
      class="error"
    >
      {{ STATUS[info.status] }}
    </p>
    <template v-else>
      <h1>Convite de {{ info.organization_name }}</h1>
      <p>Papel: <strong>{{ ROLE_LABELS[info.role] }}</strong> · enviado para {{ info.email_hint }}</p>
      <p v-if="!session.user">
        <RouterLink :to="{ path: '/entrar', query: { next: `/convite/${token}` } }">
          Entre com o e-mail convidado
        </RouterLink> para aceitar.
      </p>
      <template v-else>
        <LegalAcceptance
          :kinds="['terms', 'privacy']"
          @change="documentIds = $event"
        />
        <button
          type="button"
          :disabled="!documentIds"
          @click="accept"
        >
          Aceitar convite
        </button>
      </template>
    </template>
    <p
      v-if="error"
      role="alert"
      class="error"
    >
      {{ error }}
    </p>
  </main>
</template>
