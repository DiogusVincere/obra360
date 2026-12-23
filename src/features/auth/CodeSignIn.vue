<script setup lang="ts">
// Entrada pelo código do mesmo e-mail do link. O link só vale no navegador onde foi pedido (PKCE) e, no iPhone, abre no
// Safari, que não divide o armazenamento com o app instalado.
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { supabase } from '@/services/supabase'
import { isTabCondemned } from '@/services/pinnedUser'
import { readOnlyOffline } from '@/features/offline/readOnlyMode'
import { errorMessage } from '@/shared/lib/errors'
import { rememberFocus } from '@/shared/lib/focus'
import { bindNextEmail, consumeNext, normalizeEmail, restoreNext, snapshotNext } from './next'
import { signingInHere } from './navigation'
import { leavePage } from './transition'

const props = defineProps<{ email: string }>()
const router = useRouter()
const code = ref('')
const error = ref('')
const loading = ref(false)

async function submit() {
  error.value = ''
  const email = normalizeEmail(props.email)
  if (!email) {
    error.value = 'Digite o seu e-mail no campo E-mail.'
    return
  }
  const token = code.value.replace(/\D/g, '')
  if (!token) {
    error.value = 'Digite o código do e-mail, só os números.'
    return
  }
  const back = rememberFocus()
  loading.value = true
  let saved: string | null = null
  let afterBind: string | null = null
  try {
    // Como no pedido do link: o destino guardado sem dono passa a valer para este e-mail. Se a entrada falhar (e-mail
    // digitado errado, código vencido), o destino volta como estava, para a próxima tentativa.
    saved = snapshotNext()
    bindNextEmail(email)
    afterBind = snapshotNext()
    const { data, error: refused } = await signingInHere(() =>
      supabase.auth.verifyOtp({ email, token, type: 'email' }))
    if (refused) throw refused
    saved = null
    // Havia outra pessoa conectada: a sessão já está recarregando a aba.
    if (isTabCondemned()) return
    const next = consumeNext(data.session?.user.email)
    // Com a cópia só para leitura aberta, só uma página nova sai desse modo.
    if (readOnlyOffline.value) leavePage(next)
    else await router.replace(next)
  } catch (e) {
    restoreNext(saved, afterBind)
    const { code: reason, status } = (e ?? {}) as { code?: string; status?: number }
    if (reason === 'otp_expired') error.value = 'Código errado ou vencido. Confira o e-mail mais recente ou peça um novo.'
    else if (status === 429) error.value = 'Muitas tentativas. Espere alguns minutos e tente de novo.'
    else error.value = errorMessage(e)
  } finally {
    loading.value = false
    await back()
  }
}
</script>

<template>
  <form
    :inert="loading || undefined"
    @submit.prevent="submit"
  >
    <label for="codigo">Código do e-mail</label>
    <input
      id="codigo"
      v-model="code"
      type="text"
      autocomplete="one-time-code"
      inputmode="numeric"
      required
    >
    <button
      type="submit"
      :disabled="loading"
    >
      {{ loading ? 'Conferindo…' : 'Entrar com o código' }}
    </button>
    <p
      v-if="error"
      role="alert"
      class="error"
    >
      {{ error }}
    </p>
  </form>
</template>
