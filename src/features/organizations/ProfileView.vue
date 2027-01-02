<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { getMyProfile, updateMyProfile } from './api'
import { COUNCILS, UFS, validateProfile } from './rules'
import { useSessionStore } from '@/features/auth/session'
import { errorMessage } from '@/shared/lib/errors'
import { rememberFocus } from '@/shared/lib/focus'
import { trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import PageStamp from '@/shared/ui/PageStamp.vue'
import { config } from '@/shared/config'
import PrivacyContact from '@/shared/ui/PrivacyContact.vue'

const session = useSessionStore()
const fullName = ref('')
const council = ref('')
const number = ref('')
const uf = ref('')
const markSaved = trackUnsavedForm(() => [fullName.value, council.value, number.value, uf.value])
const error = ref('')
const saved = ref(false)
const loading = ref(true)
// Perfil que não carregou: sem o formulário (salvar em branco apagaria o registro profissional) e com "Tentar de novo".
const loadFailed = ref(false)
const saving = ref(false)
const errorEl = ref<HTMLElement | null>(null)

async function fail(message: string) {
  error.value = message
  await nextTick()
  errorEl.value?.focus()
}

async function load() {
  loading.value = true
  loadFailed.value = false
  error.value = ''
  try {
    const uid = session.user?.id
    const profile = uid ? await getMyProfile(uid) : null
    fullName.value = profile?.full_name ?? ''
    council.value = profile?.professional_council ?? ''
    number.value = profile?.council_number ?? ''
    uf.value = profile?.council_uf ?? ''
    markSaved()
  } catch (e) {
    loadFailed.value = true
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function save() {
  if (saving.value) return
  error.value = ''
  saved.value = false
  const uid = session.user?.id
  if (!uid) {
    await fail('Sua sessão terminou. Entre de novo.')
    return
  }
  const result = validateProfile({ fullName: fullName.value, council: council.value, number: number.value, uf: uf.value })
  if (!result.ok) {
    await fail(result.message)
    return
  }
  // O formulário fica inerte durante a gravação e o botão focado perde o foco: ele volta no fim.
  const back = rememberFocus()
  saving.value = true
  try {
    await updateMyProfile(uid, result.value)
    fullName.value = result.value.full_name
    markSaved()
    saved.value = true
  } catch (e) {
    await fail(errorMessage(e))
  } finally {
    saving.value = false
    await back()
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
    <div role="status">
      <p
        v-if="loading"
        class="loading"
      >
        Carregando…
      </p>
    </div>
    <p v-if="loadFailed">
      Não foi possível abrir o seu perfil agora.
      <button
        type="button"
        class="link"
        @click="load"
      >
        Tentar de novo
      </button>
    </p>
    <form
      v-if="!loading && !loadFailed"
      :inert="saving || undefined"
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
      <button
        type="submit"
        :disabled="saving"
        :aria-busy="saving"
      >
        {{ saving ? 'Salvando…' : 'Salvar perfil' }}
      </button>
    </form>
    <p role="status">
      <template v-if="saved">
        Perfil salvo.
      </template>
    </p>
    <p
      ref="errorEl"
      role="alert"
      class="error"
      tabindex="-1"
    >
      {{ error }}
    </p>
    <section aria-labelledby="perfil-dados-pessoais">
      <h2 id="perfil-dados-pessoais">
        Seus dados pessoais
      </h2>
      <PrivacyContact :email="config.privacyContactEmail" />
    </section>
  </main>
</template>
