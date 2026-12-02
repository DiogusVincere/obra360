<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { supabase } from '@/services/supabase'

const route = useRoute()
const router = useRouter()
const error = ref('')

onMounted(async () => {
  // O cliente (detectSessionInUrl + PKCE) já troca o ?code= pela sessão na inicialização.
  const { data } = await supabase.auth.getSession()
  if (!data.session) {
    error.value = 'Link inválido ou expirado. Solicite um novo.'
    return
  }
  const raw = route.query.next
  const next = typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/'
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
        Voltar
      </RouterLink>
    </p>
    <p
      v-else
      role="status"
    >
      Entrando…
    </p>
  </main>
</template>
