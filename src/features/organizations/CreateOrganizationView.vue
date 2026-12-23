<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import LegalAcceptance from './LegalAcceptance.vue'
import { createOrganization, findJustCreatedOrganization } from './api'
import { useSessionStore } from '@/features/auth/session'
import { errorMessage, isLostResponse } from '@/shared/lib/errors'
import { rememberFocus } from '@/shared/lib/focus'
import { trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import PageStamp from '@/shared/ui/PageStamp.vue'

const router = useRouter()
const session = useSessionStore()
const name = ref('')
const legalName = ref('')
const cnpj = ref('')
const fullName = ref('')
const markSaved = trackUnsavedForm(() => [name.value, legalName.value, cnpj.value, fullName.value])
const documentIds = ref<string[] | null>(null)
const error = ref('')
const loading = ref(false)
// Resposta perdida (rede caiu depois de enviar): a empresa pode ter sido criada. Antes de repetir, confere; repetir faria outra.
let lostSince = ''

async function submit() {
  if (!documentIds.value) return
  error.value = ''
  // O formulário fica inerte enquanto cria: o foco volta ao botão se a criação falhar.
  const back = rememberFocus()
  loading.value = true
  try {
    if (lostSince && session.user) {
      let existing: string | null
      try {
        existing = await findJustCreatedOrganization(session.user.id, name.value, lostSince)
      } catch {
        error.value = 'Não foi possível conferir se a empresa já foi criada. Confira a internet e tente de novo; assim não criamos duas.'
        return
      }
      if (existing) {
        markSaved()
        await router.replace(`/org/${existing}/membros`)
        return
      }
    }
    const orgId = await createOrganization({
      name: name.value, legalName: legalName.value, cnpj: cnpj.value, fullName: fullName.value, documentIds: documentIds.value,
    })
    markSaved()
    await router.replace(`/org/${orgId}/membros`)
  } catch (e) {
    // Margem de 2 min para a diferença entre o relógio do aparelho e o do servidor.
    if (isLostResponse(e) && !lostSince) lostSince = new Date(Date.now() - 2 * 60_000).toISOString()
    error.value = errorMessage(e)
  } finally {
    loading.value = false
    await back()
  }
}
</script>

<template>
  <main class="card">
    <PageStamp
      title="Criar empresa"
      subtitle="Você será o administrador e poderá convidar a equipe em seguida."
    />
    <form
      :inert="loading || undefined"
      @submit.prevent="submit"
    >
      <label for="fullName">Seu nome</label>
      <input
        id="fullName"
        v-model="fullName"
        autocomplete="name"
        required
      >
      <label for="name">Nome da empresa</label>
      <input
        id="name"
        v-model="name"
        required
        minlength="2"
        maxlength="160"
      >
      <label for="legalName">Razão social <span class="hint">Opcional. Aparece em relatórios e documentos.</span></label>
      <input
        id="legalName"
        v-model="legalName"
      >
      <label for="cnpj">CNPJ <span class="hint">Opcional. Só números ou com pontuação.</span></label>
      <input
        id="cnpj"
        v-model="cnpj"
        inputmode="numeric"
      >
      <LegalAcceptance
        :kinds="['terms', 'privacy', 'dpa']"
        @change="documentIds = $event"
      />
      <button
        type="submit"
        :disabled="loading || !documentIds"
      >
        {{ loading ? 'Criando empresa…' : 'Criar empresa' }}
      </button>
      <div role="alert">
        <p
          v-if="error"
          class="error"
        >
          {{ error }}
        </p>
      </div>
    </form>
  </main>
</template>
