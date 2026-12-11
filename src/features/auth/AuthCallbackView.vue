<script setup lang="ts">
import { onMounted, ref } from 'vue'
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

onMounted(async () => {
  // O cliente (detectSessionInUrl + PKCE) já troca o ?code= pela sessão na inicialização.
  const { data } = await supabase.auth.getSession()
  const failed = callbackFailed(preExchange(), data.session?.user.id ?? null)
  // Tira code, error e error_description da URL e do histórico (o código PKCE é de uso único).
  if (failed || route.query.code || route.query.error) await router.replace({ path: route.path, query: {}, hash: '' })
  if (!data.session) {
    error.value = 'Link inválido ou expirado. Solicite um novo.'
    return
  }
  if (failed) {
    stillSignedIn.value = maskEmail(data.session.user.email)
    return
  }
  const next = consumeNext(data.session.user.email)
  await router.replace(next)
})
</script>

<template>
  <main class="card">
    <p
      v-if="error"
      role="alert"
      class="error"
    >
      {{ error }} <RouterLink to="/entrar">
        Pedir novo link
      </RouterLink>
    </p>
    <div
      v-else-if="stillSignedIn"
      role="alert"
    >
      <p>Este link não funcionou. Você ainda está conectado como {{ stillSignedIn }}.</p>
      <button
        type="button"
        class="link"
        @click="store.signOut()"
      >
        Sair e pedir outro link
      </button>
    </div>
    <p
      v-else
      class="loading"
      role="status"
    >
      Entrando…
    </p>
  </main>
</template>
