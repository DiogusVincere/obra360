<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { getCompanyData, myPermissions, updateCompanyData, type CompanyData, type MyPermissions } from './api'
import { validateCompanyData } from './rules'
import { useSessionStore } from '@/features/auth/session'
import { ReadOnlyError, readOnlyOffline } from '@/features/offline/readOnlyMode'
import { errorMessage } from '@/shared/lib/errors'
import { rememberFocus } from '@/shared/lib/focus'
import { trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import PageStamp from '@/shared/ui/PageStamp.vue'

const props = defineProps<{ orgId: string }>()
const session = useSessionStore()
const company = ref<CompanyData | null>(null)
const me = ref<MyPermissions | null>(null)
const legalName = ref('')
const cnpj = ref('')
const cnpjError = ref('')
const error = ref('')
const saved = ref(false)
const loading = ref(true)
const loadFailed = ref(false)
const saving = ref(false)
const errorEl = ref<HTMLElement | null>(null)
const cnpjEl = ref<HTMLInputElement | null>(null)

// Só ajusta a interface: quem decide é a RLS (organizations_update só para admin).
const isAdmin = computed(() => me.value?.role === 'admin')
const markSaved = trackUnsavedForm(() => [legalName.value, cnpj.value], () => isAdmin.value && !!company.value)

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
    if (readOnlyOffline.value) throw new ReadOnlyError()
    const uid = session.user?.id
    ;[me.value, company.value] = await Promise.all([
      uid ? myPermissions(props.orgId, uid, false) : Promise.resolve(null),
      getCompanyData(props.orgId),
    ])
    legalName.value = company.value?.legal_name ?? ''
    cnpj.value = company.value?.cnpj ?? ''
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
  cnpjError.value = ''
  saved.value = false
  if (readOnlyOffline.value) {
    await fail(new ReadOnlyError().message)
    return
  }
  const result = validateCompanyData({ legalName: legalName.value, cnpj: cnpj.value })
  if (!result.ok) {
    cnpjError.value = result.message
    await nextTick()
    cnpjEl.value?.focus()
    return
  }
  // O formulário fica inerte durante a gravação e o botão focado perde o foco: ele volta no fim.
  const back = rememberFocus()
  saving.value = true
  try {
    await updateCompanyData(props.orgId, result.value)
    legalName.value = result.value.legal_name ?? ''
    cnpj.value = result.value.cnpj ?? ''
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
    <RouterLink :to="`/org/${orgId}`">
      Empresa
    </RouterLink>
    <span aria-hidden="true">/</span>
    <span aria-current="page">Dados da empresa</span>
  </nav>
  <main class="page page-after-crumbs">
    <PageStamp
      title="Dados da empresa"
      :subtitle="company?.name"
    />
    <div role="status">
      <p
        v-if="loading"
        class="loading"
      >
        Carregando…
      </p>
    </div>
    <div role="alert">
      <p
        v-if="!loading && !loadFailed && !isAdmin"
        class="warning"
      >
        Só o administrador da empresa pode corrigir a razão social e o CNPJ.
      </p>
    </div>
    <form
      v-if="!loading && isAdmin && company"
      :inert="saving || undefined"
      novalidate
      @submit.prevent="save"
    >
      <p>
        Nome da empresa: <strong>{{ company.name }}</strong>
      </p>
      <label for="empresa-razao">Razão social <span class="hint">Opcional. Aparece em relatórios e documentos.</span></label>
      <input
        id="empresa-razao"
        v-model="legalName"
        maxlength="200"
        autocomplete="organization"
      >
      <label for="empresa-cnpj">CNPJ <span class="hint">Opcional. Com ou sem pontuação; o CNPJ novo pode ter letras.</span></label>
      <input
        id="empresa-cnpj"
        ref="cnpjEl"
        v-model="cnpj"
        maxlength="18"
        autocapitalize="characters"
        autocomplete="off"
        :aria-invalid="cnpjError ? 'true' : undefined"
        :aria-describedby="cnpjError ? 'erro-cnpj' : undefined"
      >
      <p
        v-if="cnpjError"
        id="erro-cnpj"
        class="error"
      >
        {{ cnpjError }}
      </p>
      <button
        type="submit"
        :disabled="saving"
        :aria-busy="saving"
      >
        {{ saving ? 'Salvando…' : 'Salvar dados' }}
      </button>
    </form>
    <p role="status">
      <template v-if="saved">
        Dados da empresa salvos.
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
    <div
      v-if="loadFailed"
      class="actions"
    >
      <button
        type="button"
        @click="load"
      >
        Tentar novamente
      </button>
    </div>
  </main>
</template>
