<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from './session'
import CodeSignIn from './CodeSignIn.vue'
import { releaseNextEmail } from './next'
import { errorMessage } from '@/shared/lib/errors'
import { rememberFocus } from '@/shared/lib/focus'
import { trackUnsavedEdits } from '@/shared/lib/unsavedEdits'
import PageStamp from '@/shared/ui/PageStamp.vue'

const route = useRoute()
const router = useRouter()
const store = useSessionStore()
const email = ref('')
const sent = ref(false)
const error = ref('')
const loading = ref(false)
// O iOS pode descarregar o app instalado enquanto a pessoa lê o e-mail: na volta, o código vale sem pedir outro envio.
const hasCode = ref(false)
// Ao entrar com o código, o e-mail digitado já foi usado: perguntar antes de sair da tela travaria o login.
trackUnsavedEdits(() => !sent.value && !hasCode.value && !!email.value.trim())

// O destino pós-login vem só do armazenamento da aba (next.ts), nunca da URL.
onMounted(() => { if ('next' in route.query) void router.replace({ path: route.path }) })

// O botão focado some ao voltar para o formulário: o foco vai para o campo de e-mail que reaparece.
async function useOtherEmail() {
  // Quem errou o e-mail não perde o convite: o destino volta a valer para o destinatário certo (a dica continua barrando os outros).
  releaseNextEmail(email.value)
  sent.value = false
  await nextTick()
  document.getElementById('email')?.focus()
}

// "Já tenho um código" abre o campo do código: o foco vai para ele.
async function openCode() {
  hasCode.value = true
  await nextTick()
  document.getElementById('codigo')?.focus()
}

async function submit() {
  error.value = ''
  // Ao enviar, o formulário some e o campo do código aparece: o foco vai para ele.
  const back = rememberFocus(() => document.getElementById('codigo'))
  loading.value = true
  try {
    await store.sendMagicLink(email.value)
    sent.value = true
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
    await back()
  }
}
</script>

<template>
  <main class="card card-narrow">
    <PageStamp
      title="Entrar"
      subtitle="Sem senha: você recebe por e-mail um link de acesso e um código de 8 números."
    />
    <div role="status">
      <div
        v-if="sent"
        class="success"
      >
        <p>Link enviado para <strong>{{ email }}</strong>.</p>
        <p>Abra o e-mail neste aparelho e toque no link. Se usa o app instalado, digite abaixo o código de 8 números que veio no e-mail.</p>
        <p>O link e o código valem por 10 minutos e só podem ser usados uma vez. Se vencerem, peça outro.</p>
      </div>
    </div>
    <CodeSignIn
      v-if="sent"
      :email="email"
    />
    <div
      v-if="sent"
      class="actions"
    >
      <button
        type="button"
        class="link"
        @click="useOtherEmail"
      >
        Usar outro e-mail
      </button>
    </div>
    <form
      v-else
      :inert="loading || undefined"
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
      <button
        type="button"
        class="link"
        @click="openCode"
      >
        Já tenho um código
      </button>
      <p
        v-if="error"
        role="alert"
        class="error"
      >
        {{ error }}
      </p>
    </form>
    <CodeSignIn
      v-if="hasCode && !sent"
      :email="email"
    />
  </main>
</template>
