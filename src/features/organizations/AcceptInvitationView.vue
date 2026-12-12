<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import LegalAcceptance from './LegalAcceptance.vue'
import { acceptInvitation, getInvitation } from './api'
import { useSessionStore } from '@/features/auth/session'
import { errorMessage } from '@/shared/lib/errors'
import { saveNext } from '@/features/auth/next'
import { ROLE_LABELS } from '@/shared/lib/format'
import PageStamp from '@/shared/ui/PageStamp.vue'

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
  unavailable: 'Este convite não está disponível no momento. Fale com quem convidou você.',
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
    <p
      v-if="loading"
      class="loading"
      role="status"
    >
      Abrindo convite…
    </p>
    <p
      v-else-if="!info"
      role="alert"
      class="error"
    >
      Convite não encontrado. Confira se o link foi copiado inteiro ou peça um novo a quem convidou você.
    </p>
    <p
      v-else-if="info.status !== 'valid'"
      role="alert"
      class="error"
    >
      {{ STATUS[info.status] }}
    </p>
    <template v-else>
      <PageStamp
        :title="`Convite de ${info.organization_name}`"
        :cells="[
          { label: 'Papel', value: ROLE_LABELS[info.role] ?? info.role },
          { label: 'Enviado para', value: info.email_hint },
        ]"
      />
      <template v-if="!session.user">
        <p>Para aceitar, entre com o e-mail que recebeu o convite.</p>
        <RouterLink
          :to="{ path: '/entrar' }"
          replace
          class="button"
          @click="saveNext(`/convite/${token}`, undefined, undefined, undefined, info.email_hint)"
        >
          Entrar para aceitar
        </RouterLink>
      </template>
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
