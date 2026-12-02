<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { useSessionStore } from './session'
import { errorMessage } from '@/shared/lib/errors'
import { config } from '@/shared/config'

const route = useRoute()
const store = useSessionStore()
const email = ref('')
const sent = ref(false)
const error = ref('')
const loading = ref(false)

async function submit() {
  error.value = ''
  loading.value = true
  try {
    await store.sendMagicLink(email.value, String(route.query.next ?? '/'))
    sent.value = true
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="card">
    <h1>{{ config.appName }}</h1>
    <p
      v-if="sent"
      role="status"
    >
      Enviamos um link de acesso para <strong>{{ email }}</strong>. Abra o e-mail neste aparelho para entrar.
    </p>
    <form
      v-else
      @submit.prevent="submit"
    >
      <label for="email">E-mail</label>
      <input
        id="email"
        v-model="email"
        type="email"
        autocomplete="email"
        required
      >
      <button
        type="submit"
        :disabled="loading"
      >
        {{ loading ? 'Enviando…' : 'Receber link de acesso' }}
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
