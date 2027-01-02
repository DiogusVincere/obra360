<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import LegalAcceptance from './LegalAcceptance.vue'
import { acceptInvitation, getInvitation, getMyProfile } from './api'
import { validateFullName } from './rules'
import { useSessionStore } from '@/features/auth/session'
import { errorMessage } from '@/shared/lib/errors'
import { trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import { matchesHint, normalizeEmail, saveNext } from '@/features/auth/next'
import { ROLE_LABELS } from '@/shared/lib/format'
import PageStamp from '@/shared/ui/PageStamp.vue'

const props = defineProps<{ token: string }>()
const router = useRouter()
const session = useSessionStore()
const info = ref<Awaited<ReturnType<typeof getInvitation>>>(null)
const documentIds = ref<string[] | null>(null)
const fullName = ref('')
// O nome que já está no perfil não muda ao aceitar o convite (o banco só grava o nome de quem ainda não tem um).
const nameLocked = ref(false)
const nameSaved = trackUnsavedForm(() => fullName.value)
const error = ref('')
const loading = ref(true)
const submitting = ref(false)
const errorEl = ref<HTMLElement | null>(null)
// Convite que não abre (não encontrado, usado, vencido): o aviso recebe o foco quando a consulta termina.
const problemEl = ref<HTMLElement | null>(null)

async function fail(message: string) {
  error.value = message
  await nextTick()
  errorEl.value?.focus()
}

const STATUS: Record<string, string> = {
  used: 'Este convite já foi utilizado. Se foi você quem o aceitou, a empresa já está na sua lista: abra o início.',
  expired: 'Este convite expirou. Peça um novo a quem convidou você.',
  revoked: 'Este convite foi cancelado. Peça um novo a quem convidou você.',
  unavailable: 'Este convite não está disponível no momento. Fale com quem convidou você.',
}

// Quem entrou com outro e-mail não aceita este convite (o banco recusaria só no fim): avisa antes do formulário, sem dizer nenhum
// e-mail além da dica mascarada que a tela já mostra.
const otherEmail = computed(() => {
  const mine = normalizeEmail(session.user?.email)
  return !!mine && !!info.value?.email_hint && !matchesHint(mine, info.value.email_hint)
})
async function signOutToSwitch() {
  saveNext(`/convite/${props.token}`, undefined, undefined, undefined, info.value?.email_hint)
  await session.signOut({ keepNext: true })
}

// Falha ao abrir o convite (rede, servidor) não é "convite não encontrado": a pessoa não pode descartar um convite válido.
const loadError = ref('')
const mainEl = ref<HTMLElement | null>(null)

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    info.value = await getInvitation(props.token)
    // Se a pessoa já tem nome no perfil, ele vem preenchido.
    if (session.user) fullName.value = (await getMyProfile(session.user.id).catch(() => null))?.full_name ?? ''
    nameLocked.value = fullName.value.trim().length >= 2
    nameSaved()
  } catch (e) {
    loadError.value = errorMessage(e)
  } finally {
    loading.value = false
    await nextTick()
    problemEl.value?.focus()
  }
}
onMounted(load)
// "Tentar de novo" deu certo: o botão sumiu da tela, então o foco vai para o título do convite.
async function retry() {
  await load()
  const title = !loadError.value && info.value?.status === 'valid' ? mainEl.value?.querySelector('h1') : null
  if (title) {
    title.tabIndex = -1
    title.focus()
  }
}

async function accept() {
  if (!documentIds.value || submitting.value) return
  error.value = ''
  // Nome travado vem do perfil e o banco o mantém: um nome antigo e curto não pode travar o aceite.
  const name = nameLocked.value ? { ok: true as const, value: fullName.value.trim() } : validateFullName(fullName.value)
  if (!name.ok) {
    await fail(name.message)
    return
  }
  submitting.value = true
  try {
    const orgId = await acceptInvitation(props.token, documentIds.value, name.value)
    nameSaved()
    await router.replace(`/org/${orgId}`)
  } catch (e) {
    await fail(errorMessage(e))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <main
    ref="mainEl"
    class="card"
  >
    <div role="status">
      <p
        v-if="loading"
        class="loading"
      >
        Abrindo convite…
      </p>
    </div>
    <div role="alert">
      <p
        v-if="!loading && loadError"
        ref="problemEl"
        tabindex="-1"
        class="error"
      >
        Não foi possível abrir o convite: {{ loadError }}
        <button
          type="button"
          class="link"
          @click="retry"
        >
          Tentar de novo
        </button>
      </p>
      <p
        v-else-if="!loading && !info"
        ref="problemEl"
        tabindex="-1"
        class="error"
      >
        Convite não encontrado. Confira se o link foi copiado inteiro ou peça um novo a quem convidou você.
      </p>
      <p
        v-else-if="!loading && info && info.status !== 'valid'"
        ref="problemEl"
        tabindex="-1"
        class="error"
      >
        {{ STATUS[info.status] }}
        <RouterLink
          to="/"
          class="link"
        >
          Ir para o início
        </RouterLink>
      </p>
    </div>
    <template v-if="!loading && info && info.status === 'valid'">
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
      <div
        v-else-if="otherEmail"
        role="alert"
      >
        <p class="error">
          Você entrou com um e-mail diferente do que recebeu este convite (veja "Enviado para", acima). Para aceitar, saia e entre com
          o e-mail do convite. Se o convite foi para o e-mail errado, peça um novo a quem convidou você.
        </p>
        <button
          type="button"
          @click="signOutToSwitch"
        >
          Sair e entrar com outro e-mail
        </button>
      </div>
      <div
        v-else
        :inert="submitting || undefined"
      >
        <label for="accept-full-name">Nome completo</label>
        <input
          id="accept-full-name"
          v-model="fullName"
          autocomplete="name"
          :readonly="nameLocked"
          required
          minlength="2"
          maxlength="120"
        >
        <p
          v-if="nameLocked"
          class="hint"
        >
          Este é o nome do seu perfil e não muda ao aceitar o convite.
        </p>
        <LegalAcceptance
          :kinds="['terms', 'privacy']"
          @change="documentIds = $event"
        />
        <button
          type="button"
          :disabled="!documentIds || fullName.trim().length < 2 || submitting"
          :aria-busy="submitting"
          @click="accept"
        >
          {{ submitting ? 'Enviando…' : 'Aceitar convite' }}
        </button>
      </div>
    </template>
    <p
      ref="errorEl"
      role="alert"
      class="error"
      tabindex="-1"
    >
      {{ error }}
    </p>
  </main>
</template>
