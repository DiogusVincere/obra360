<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { supabase } from '@/services/supabase'
import { consumeNext } from './next'

const router = useRouter()
const route = useRoute()
const error = ref('')

onMounted(async () => {
  // O cliente (detectSessionInUrl + PKCE) já troca o ?code= pela sessão na inicialização.
  const { data } = await supabase.auth.getSession()
  if (!data.session) {
    error.value = 'Link inválido ou expirado. Solicite um novo.'
    // Tira code, error e error_description da URL e do histórico (o código PKCE é de uso único).
    await router.replace({ path: route.path, query: {}, hash: '' })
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
    <p
      v-else
      class="loading"
      role="status"
    >
      Entrando…
    </p>
  </main>
</template>
