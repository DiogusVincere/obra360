<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { useRouter } from 'vue-router'
import LegalAcceptance from './LegalAcceptance.vue'
import { createOrganization, findJustCreatedOrganization } from './api'
import { useSessionStore } from '@/features/auth/session'
import { errorMessage, isLostResponse } from '@/shared/lib/errors'
import { rememberFocus } from '@/shared/lib/focus'
import { trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import PageStamp from '@/shared/ui/PageStamp.vue'

const router = useRouter()
const session = useSessionStore()
const name = ref('')
const legalName = ref('')
const cnpj = ref('')
const fullName = ref('')
const markSaved = trackUnsavedForm(() => [name.value, legalName.value, cnpj.value, fullName.value])
const documentIds = ref<string[] | null>(null)
const error = ref('')
const loading = ref(false)
// Resposta perdida (rede caiu depois de enviar): a empresa pode ter sido criada. Antes de repetir, confere; repetir faria outra.
// Cada tentativa perdida guarda o nome enviado: quem corrige o nome e reenvia ainda acha a empresa gravada com o anterior.
// shortcut: a conferência é pelo nome nos últimos minutos; duas empresas de propósito com o mesmo nome nesse intervalo
// seriam confundidas. A correção de raiz é um id de pedido gravado no banco (como no envio de PDF); rara demais para a migração.
let lostSince = ''
const lostNames = new Set<string>()
const found = ref<{ id: string; name: string } | null>(null)
const noticeEl = ref<HTMLElement | null>(null)
// Criar outra de propósito: esquece a busca e já envia (o botão tocado some; o foco vai ao botão de criar se falhar).
function createAnyway() {
  found.value = null
  lostSince = ''
  lostNames.clear()
  return submit()
}
const submitEl = ref<HTMLButtonElement | null>(null)

async function submit() {
  if (!documentIds.value) return
  error.value = ''
  found.value = null
  // O formulário fica inerte enquanto cria: o foco volta ao botão se a criação falhar.
  const back = rememberFocus(() => submitEl.value)
  // Hora tomada antes de chamar: um pedido lento não deixa a janela começar depois da gravação. Margem de 2 min para a
  // diferença entre o relógio do aparelho e o do servidor.
  const attemptAt = new Date(Date.now() - 2 * 60_000).toISOString()
  const sentName = name.value.trim()
  loading.value = true
  try {
    if (lostSince && session.user) {
      let existing: { id: string; name: string } | null
      try {
        existing = await findJustCreatedOrganization(session.user.id, [...lostNames, sentName], lostSince)
      } catch {
        error.value = 'Não foi possível conferir se a empresa já foi criada. Confira a internet e tente de novo; assim não criamos duas.'
        return
      }
      if (existing) {
        if (existing.name.trim().toLowerCase() === sentName.toLowerCase()) {
          markSaved()
          await router.replace(`/org/${existing.id}/membros`)
        } else {
          // Nome diferente do que está na tela: a pessoa decide entre abrir a que já existe e criar outra.
          found.value = existing
          await nextTick()
          noticeEl.value?.focus()
        }
        return
      }
    }
    const orgId = await createOrganization({
      name: name.value, legalName: legalName.value, cnpj: cnpj.value, fullName: fullName.value, documentIds: documentIds.value,
    })
    markSaved()
    await router.replace(`/org/${orgId}/membros`)
  } catch (e) {
    if (isLostResponse(e)) {
      lostSince ||= attemptAt
      lostNames.add(sentName)
    }
    error.value = errorMessage(e)
  } finally {
    loading.value = false
    await back()
  }
}
</script>

<template>
  <main class="card">
    <PageStamp
      title="Criar empresa"
      subtitle="Você será o administrador e poderá convidar a equipe em seguida."
    />
    <form
      :inert="loading || undefined"
      @submit.prevent="submit"
    >
      <label for="fullName">Seu nome</label>
      <input
        id="fullName"
        v-model="fullName"
        autocomplete="name"
        required
      >
      <label for="name">Nome da empresa</label>
      <input
        id="name"
        v-model="name"
        required
        minlength="2"
        maxlength="160"
      >
      <label for="legalName">Razão social <span class="hint">Opcional. Aparece em relatórios e documentos.</span></label>
      <input
        id="legalName"
        v-model="legalName"
      >
      <label for="cnpj">CNPJ <span class="hint">Opcional. Com ou sem pontuação; o CNPJ novo pode ter letras.</span></label>
      <input
        id="cnpj"
        v-model="cnpj"
        autocapitalize="characters"
      >
      <LegalAcceptance
        :kinds="['terms', 'privacy', 'dpa']"
        @change="documentIds = $event"
      />
      <button
        ref="submitEl"
        type="submit"
        :disabled="loading || !documentIds"
      >
        {{ loading ? 'Criando empresa…' : 'Criar empresa' }}
      </button>
      <div role="alert">
        <p
          v-if="error"
          class="error"
        >
          {{ error }}
        </p>
      </div>
      <div role="status">
        <p
          v-if="found"
          ref="noticeEl"
          tabindex="-1"
          class="warning"
        >
          A empresa «{{ found.name }}» já foi criada na tentativa anterior (a resposta se perdeu).
          <RouterLink
            :to="`/org/${found.id}/membros`"
            class="link"
          >
            Abrir «{{ found.name }}»
          </RouterLink>
          <button
            type="button"
            class="link"
            @click="createAnyway"
          >
            Criar outra mesmo assim
          </button>
        </p>
      </div>
    </form>
  </main>
</template>
