<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import LegalAcceptance from './LegalAcceptance.vue'
import { createOrganization } from './api'
import { errorMessage } from '@/shared/lib/errors'

const router = useRouter()
const name = ref('')
const legalName = ref('')
const cnpj = ref('')
const fullName = ref('')
const documentIds = ref<string[] | null>(null)
const error = ref('')
const loading = ref(false)

async function submit() {
  if (!documentIds.value) return
  error.value = ''
  loading.value = true
  try {
    const orgId = await createOrganization({
      name: name.value, legalName: legalName.value, cnpj: cnpj.value, fullName: fullName.value, documentIds: documentIds.value,
    })
    await router.replace(`/org/${orgId}/membros`)
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="card">
    <h1>Criar empresa</h1>
    <form @submit.prevent="submit">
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
      <label for="legalName">Razão social (opcional)</label>
      <input
        id="legalName"
        v-model="legalName"
      >
      <label for="cnpj">CNPJ (opcional)</label>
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
        Criar empresa
      </button>
      <p
        v-if="error"
        role="alert"
        class="error"
      >
        {{ error }}
      </p>
    </form>
  </main>
</template>
