<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import LegalAcceptance from './LegalAcceptance.vue'
import { createOrganization } from './api'
import { errorMessage } from '@/shared/lib/errors'
import { rememberFocus } from '@/shared/lib/focus'
import { trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import PageStamp from '@/shared/ui/PageStamp.vue'

const router = useRouter()
const name = ref('')
const legalName = ref('')
const cnpj = ref('')
const fullName = ref('')
const markSaved = trackUnsavedForm(() => [name.value, legalName.value, cnpj.value, fullName.value])
const documentIds = ref<string[] | null>(null)
const error = ref('')
const loading = ref(false)

async function submit() {
  if (!documentIds.value) return
  error.value = ''
  // O formulário fica inerte enquanto cria: o foco volta ao botão se a criação falhar.
  const back = rememberFocus()
  loading.value = true
  try {
    const orgId = await createOrganization({
      name: name.value, legalName: legalName.value, cnpj: cnpj.value, fullName: fullName.value, documentIds: documentIds.value,
    })
    markSaved()
    await router.replace(`/org/${orgId}/membros`)
  } catch (e) {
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
