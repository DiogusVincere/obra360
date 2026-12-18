<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from './session'
import { errorMessage } from '@/shared/lib/errors'
import { trackUnsavedEdits } from '@/shared/lib/unsavedEdits'
import PageStamp from '@/shared/ui/PageStamp.vue'

const route = useRoute()
const router = useRouter()
const store = useSessionStore()
const email = ref('')
const sent = ref(false)
trackUnsavedEdits(() => !sent.value && !!email.value.trim())
const error = ref('')
const loading = ref(false)

// O destino pós-login vem só do armazenamento da aba (next.ts), nunca da URL.
onMounted(() => { if ('next' in route.query) void router.replace({ path: route.path }) })

async function submit() {
  error.value = ''
  loading.value = true
  try {
    await store.sendMagicLink(email.value)
    sent.value = true
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="card card-narrow">
    <PageStamp
      title="Entrar"
      subtitle="Sem senha: você recebe um link de acesso no seu e-mail."
    />
    <div
      v-if="sent"
      class="success"
      role="status"
    >
      <p>Link enviado para <strong>{{ email }}</strong>.</p>
      <p>Abra o e-mail neste aparelho e toque no link. Ele vale por pouco tempo e só uma vez.</p>
    </div>
    <div
      v-if="sent"
      class="actions"
    >
      <button
        type="button"
        class="link"
        @click="sent = false"
      >
        Usar outro e-mail
      </button>
    </div>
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
        inputmode="email"
        required
      >
      <button
        type="submit"
        :disabled="loading"
      >
        {{ loading ? 'Enviando link…' : 'Enviar link de acesso' }}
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
