<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { supabase } from '@/services/supabase'
import { useSessionStore } from './session'
import { callbackFailed, maskEmail, preExchange } from './callbackFailure'
import { consumeNext } from './next'

const router = useRouter()
const route = useRoute()
const store = useSessionStore()
const error = ref('')
// O link falhou mas já havia uma sessão (outra pessoa conectada): nunca entra como ela com o destino do link.
const stillSignedIn = ref('')
const alertRef = ref<HTMLElement | null>(null)

onMounted(async () => {
  // O cliente (detectSessionInUrl + PKCE) já troca o ?code= pela sessão na inicialização.
  const { data } = await supabase.auth.getSession()
  const failed = callbackFailed(preExchange(), data.session?.user.id ?? null)
  // Tira code, error e error_description da URL e do histórico (o código PKCE é de uso único).
  if (failed || route.query.code || route.query.error) await router.replace({ path: route.path, query: {}, hash: '' })
  if (!data.session) {
    error.value = 'Link inválido ou expirado. Solicite um novo.'
    await nextTick()
    alertRef.value?.focus()
    return
  }
  if (failed) {
    stillSignedIn.value = maskEmail(data.session.user.email)
    await nextTick()
    alertRef.value?.focus()
    return
  }
  const next = consumeNext(data.session.user.email)
  await router.replace(next)
})
</script>

<template>
  <main class="card">
    <div role="status">
      <p
        v-if="!error && !stillSignedIn"
        class="loading"
      >
        Entrando…
      </p>
    </div>
    <div role="alert">
      <p
        v-if="error"
        ref="alertRef"
        tabindex="-1"
        class="error"
      >
        {{ error }}
      </p>
      <p
        v-else-if="stillSignedIn"
        ref="alertRef"
        tabindex="-1"
      >
        Este link venceu ou já foi usado. A conta {{ stillSignedIn }} continua aberta neste aparelho.
      </p>
    </div>
    <div
      v-if="error || stillSignedIn"
      class="actions"
    >
      <RouterLink
        v-if="error"
        to="/entrar"
        class="link"
      >
        Pedir novo link
      </RouterLink>
      <template v-else>
        <RouterLink
          to="/"
          class="link"
        >
          Continuar nesta conta
        </RouterLink>
        <button
          type="button"
          class="link"
          @click="store.signOut({ keepNext: true })"
        >
          Sair desta conta e pedir outro link
        </button>
      </template>
    </div>
  </main>
</template>

<style scoped>
/* O link é um <a> em linha: sem isto, a altura mínima de 44 px da classe .link não vale para ele. */
a.link {
  display: inline-flex;
  align-items: center;
}
</style>
