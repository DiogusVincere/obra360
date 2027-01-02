<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { classifyFailure } from '@/features/offline/errors'
import { startOfflineQueue } from '@/features/offline/lazy'
import { CACHE_READ_TIMEOUT_MS, offlineDbState } from '@/features/offline/rawDb'
import { ReadOnlyError, readOnlyOffline } from '@/features/offline/readOnlyMode'
import { myMemberships, readableProjects } from '@/features/organizations/api'
import { useSessionStore } from '@/features/auth/session'
import { takeInviteMismatch } from '@/features/auth/next'
import { errorMessage } from '@/shared/lib/errors'
import { ROLE_LABELS } from '@/shared/lib/format'
import PageStamp from '@/shared/ui/PageStamp.vue'
import SavedProjects from '@/features/offline/SavedProjects.vue'

const router = useRouter()
const session = useSessionStore()
const orgs = ref<Awaited<ReturnType<typeof myMemberships>>>([])
const loading = ref(true)
// O convite aberto foi enviado para outro e-mail (o destino foi descartado ao entrar): explica, sem dizer qual e-mail.
const inviteOtherEmail = takeInviteMismatch()

const error = ref('')
// Sem resposta do servidor (falha de rede ou demora): mostra as obras guardadas até ele responder ou recusar.
const noAnswer = ref(false)
let request = 0
let timer: ReturnType<typeof setTimeout> | undefined

async function load() {
  const current = ++request
  loading.value = true
  error.value = ''
  clearTimeout(timer)
  timer = setTimeout(() => { noAnswer.value = true }, CACHE_READ_TIMEOUT_MS)
  try {
    // Login vencido e sem rede: não pergunta ao servidor, vai direto ao que está guardado.
    if (readOnlyOffline.value) throw new ReadOnlyError()
    const uid = session.user?.id
    const answer = uid ? await myMemberships(uid, false) : []
    if (current !== request) return
    orgs.value = answer
    noAnswer.value = false
    if (uid) void dropLostCopies(uid).catch(() => undefined)
  } catch (e) {
    if (current !== request) return
    noAnswer.value = readOnlyOffline.value || classifyFailure(e) === 'network'
    error.value = errorMessage(e)
    return
  } finally {
    if (current === request) {
      clearTimeout(timer)
      loading.value = false
    }
  }
  if (orgs.value.length > 0 && orgs.value.every((m) => m.role === 'client')) {
    await router.replace('/portal/obras')
    return
  }
  if (orgs.value.length > 0) void startOfflineQueue().catch(() => undefined)
  const only = orgs.value[0]
  if (orgs.value.length === 1 && only) await router.replace(`/org/${only.organization_id}`)
}
/** Em segundo plano: cópias de obras a que a pessoa perdeu o acesso saem do aparelho. Sem banco local, nem pergunta. */
async function dropLostCopies(uid: string) {
  if (await offlineDbState() !== 'sim') return
  const { dropLostProjects } = await import('@/features/offline/cache')
  await dropLostProjects(uid, readableProjects, () => session.user?.id === uid)
}
onMounted(load)
// Resposta que chega depois de a pessoa abrir uma obra guardada não pode levá-la a outra tela.
onUnmounted(() => { request++; clearTimeout(timer) })
</script>

<template>
  <main class="card">
    <p
      v-if="inviteOtherEmail && !loading && !error"
      class="warning"
      role="status"
    >
      O convite que você abriu foi enviado para outro e-mail. Para aceitá-lo, saia do app, entre com o e-mail que recebeu o convite
      e abra o link do convite de novo. Se o convite foi para o e-mail errado, peça um novo a quem convidou você.
    </p>
    <template v-if="loading || error">
      <p
        v-if="loading"
        class="loading"
        role="status"
      >
        Carregando suas empresas…
      </p>
      <template v-else>
        <PageStamp title="Não foi possível carregar suas empresas" />
        <p
          class="error"
          role="alert"
        >
          {{ error }}
        </p>
        <p class="hint">
          Confira a internet e toque em "Tentar novamente". Se continuar, saia e entre de novo.
        </p>
      </template>
      <SavedProjects
        v-if="noAnswer"
        :waiting="loading"
      />
      <div
        v-if="error || noAnswer"
        class="actions"
      >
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
        Foi convidado por alguém? Não crie uma empresa: abra o link do convite que você recebeu.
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
