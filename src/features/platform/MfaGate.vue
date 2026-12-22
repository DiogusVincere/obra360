<script setup lang="ts">
// Segundo fator do administrador da plataforma (ADR-0009). Aqui é só a tela: quem exige aal2 é o banco.
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { supabase } from '@/services/supabase'
import { rememberFocus } from '@/shared/lib/focus'
import PageStamp from '@/shared/ui/PageStamp.vue'

const emit = defineEmits<{ verified: [] }>()
const step = ref<'checking' | 'enroll' | 'code' | 'failed'>('checking')
const factorId = ref('')
const qr = ref('')
const secret = ref('')
const code = ref('')
const busy = ref(false)
const error = ref('')

async function check() {
  step.value = 'checking'
  error.value = ''
  try {
    const level = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    if (level.error) throw level.error
    if (level.data.currentLevel === 'aal2') return emit('verified')
    const factors = await supabase.auth.mfa.listFactors()
    if (factors.error) throw factors.error
    const registered = factors.data.totp[0]
    if (registered) {
      factorId.value = registered.id
      step.value = 'code'
      return
    }
    // Cadastro começado e não confirmado: sem o código na tela não serve, e o nome repetido impede outro.
    for (const factor of factors.data.all) {
      if (factor.factor_type !== 'totp' || factor.status !== 'unverified') continue
      const removed = await supabase.auth.mfa.unenroll({ factorId: factor.id })
      if (removed.error) throw removed.error
    }
    const enrolled = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Obra360 plataforma' })
    if (enrolled.error) throw enrolled.error
    factorId.value = enrolled.data.id
    secret.value = enrolled.data.totp.secret
    // A CSP não aceita data: em imagem; o mesmo SVG vai por blob:.
    // style="fill:…" do SVG vira atributo: com style-src 'self', o QR poderia sair todo preto.
    const code = enrolled.data.totp.qr_code
    const svg = code.slice(code.indexOf('<')).replace(/style="fill:\s*([^;"]+)[^"]*"/g, 'fill="$1"')
    qr.value = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    step.value = 'enroll'
  } catch {
    step.value = 'failed'
    error.value = 'Não foi possível preparar o segundo fator. Confira a internet e tente novamente.'
  }
}

async function verify() {
  if (busy.value) return
  const back = rememberFocus()
  busy.value = true
  error.value = ''
  let failure: { code?: string } | null
  try {
    failure = (await supabase.auth.mfa.challengeAndVerify({ factorId: factorId.value, code: code.value.trim() })).error
  } catch {
    failure = {}
  } finally {
    busy.value = false
    await back()
  }
  if (failure) {
    code.value = ''
    error.value = failure.code === 'mfa_verification_failed'
      ? 'Código não aceito. Digite o código que aparece agora no aplicativo.'
      : 'Não foi possível conferir o código. Confira a internet, espere um pouco e tente novamente.'
    return
  }
  emit('verified')
}

onMounted(check)
onBeforeUnmount(() => {
  if (qr.value) URL.revokeObjectURL(qr.value)
})
</script>

<template>
  <main class="card card-narrow">
    <PageStamp
      title="Segundo fator"
      subtitle="O painel da plataforma pede um código do aplicativo autenticador, além do link de acesso."
    />
    <p
      v-if="step === 'checking'"
      role="status"
    >
      Verificando…
    </p>
    <template v-if="step === 'enroll'">
      <p>No aplicativo autenticador do seu celular, leia o QR code ou digite o código abaixo. Depois informe os 6 números.</p>
      <img
        :src="qr"
        alt="QR code para o aplicativo autenticador"
        width="200"
        height="200"
      >
      <p>Código para digitar: <code>{{ secret }}</code></p>
    </template>
    <form
      v-if="step === 'enroll' || step === 'code'"
      :inert="busy || undefined"
      @submit.prevent="verify"
    >
      <label for="totp">Código de 6 números</label>
      <input
        id="totp"
        v-model="code"
        type="text"
        inputmode="numeric"
        autocomplete="one-time-code"
        pattern="[0-9]{6}"
        maxlength="6"
        required
      >
      <button
        type="submit"
        :disabled="busy"
      >
        {{ busy ? 'Conferindo…' : 'Confirmar' }}
      </button>
    </form>
    <p
      v-if="error"
      role="alert"
      class="error"
    >
      {{ error }}
    </p>
    <button
      v-if="step === 'failed'"
      type="button"
      @click="check"
    >
      Tentar de novo
    </button>
  </main>
</template>
