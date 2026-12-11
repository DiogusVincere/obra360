<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getMyProfile, updateMyProfile } from './api'
import { COUNCILS, UFS, validateProfile } from './rules'
import { useSessionStore } from '@/features/auth/session'
import { errorMessage } from '@/shared/lib/errors'
import PageStamp from '@/shared/ui/PageStamp.vue'

const session = useSessionStore()
const fullName = ref('')
const council = ref('')
const number = ref('')
const uf = ref('')
const error = ref('')
const saved = ref(false)
const loading = ref(true)

onMounted(async () => {
  try {
    const uid = session.user?.id
    const profile = uid ? await getMyProfile(uid) : null
    fullName.value = profile?.full_name ?? ''
    council.value = profile?.professional_council ?? ''
    number.value = profile?.council_number ?? ''
    uf.value = profile?.council_uf ?? ''
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
})

async function save() {
  error.value = ''
  saved.value = false
  const uid = session.user?.id
  if (!uid) return
  const result = validateProfile({ fullName: fullName.value, council: council.value, number: number.value, uf: uf.value })
  if (!result.ok) {
    error.value = result.message
    return
  }
  try {
    await updateMyProfile(uid, result.value)
    fullName.value = result.value.full_name
    saved.value = true
  } catch (e) {
    error.value = errorMessage(e)
  }
}
</script>

<template>
  <nav
    class="crumbs"
    aria-label="Caminho"
  >
    <RouterLink to="/">
      Início
    </RouterLink>
    <span aria-hidden="true">/</span>
    <span aria-current="page">Meu perfil</span>
  </nav>
  <main class="page page-after-crumbs">
    <PageStamp
      title="Meu perfil"
      subtitle="Seu nome aparece nos registros da obra. O registro profissional é exigido de quem valida serviços."
    />
    <p
      v-if="loading"
      class="loading"
      role="status"
    >
      Carregando…
    </p>
    <form
      v-else
      @submit.prevent="save"
    >
      <label for="perfil-nome">Nome completo</label>
      <input
        id="perfil-nome"
        v-model="fullName"
        autocomplete="name"
        required
        minlength="2"
        maxlength="120"
      >
      <label for="perfil-conselho">Conselho profissional <span class="hint">Opcional.</span></label>
      <select
        id="perfil-conselho"
        v-model="council"
      >
        <option value="">
          Nenhum
        </option>
        <option
          v-for="c in COUNCILS"
          :key="c"
          :value="c"
        >
          {{ c }}
        </option>
      </select>
      <label for="perfil-registro">Número do registro</label>
      <input
        id="perfil-registro"
        v-model="number"
        maxlength="30"
        autocomplete="off"
      >
      <label for="perfil-uf">UF do registro</label>
      <select
        id="perfil-uf"
        v-model="uf"
      >
        <option value="">
          Selecione
        </option>
        <option
          v-for="state in UFS"
          :key="state"
          :value="state"
        >
          {{ state }}
        </option>
      </select>
      <button type="submit">
        Salvar perfil
      </button>
    </form>
    <p
      v-if="saved"
      role="status"
    >
      Perfil salvo.
    </p>
    <p
      v-if="error"
      role="alert"
      class="error"
    >
      {{ error }}
    </p>
  </main>
</template>
