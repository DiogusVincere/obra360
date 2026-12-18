<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { trackOpenLink } from '@/shared/lib/unsavedEdits'
import { reportError, reportStorage } from './api'

const route = useRoute()
const router = useRouter()
// O token sai da barra de endereços e do histórico assim que é lido; fica só em memória nesta aba.
const token = ref('')
trackOpenLink(() => !!token.value && 'Depois de recarregar, abra de novo o link do relatório que você recebeu.')
const url = ref('')
const error = ref('')
const busy = ref(false)
let request = 0
// Uma mensagem só: não diz se o link foi revogado, venceu ou nunca existiu.
const LINK_UNAVAILABLE = 'Link indisponível. Peça um novo link à construtora.'

function clearPdf() {
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = ''
}

onBeforeUnmount(() => {
  request++
  clearPdf()
  robots.remove()
})

watch(() => route.hash, (hash) => {
  if (!hash) return
  token.value = hash.slice(1)
  void router.replace({ hash: '' })
  request++
  clearPdf()
  error.value = ''
  busy.value = false
}, { immediate: true })

// Página de link não deve ser indexada (o token já fica fora da URL; isto cobre buscadores e prévias).
const robots = document.createElement('meta')
robots.name = 'robots'
robots.content = 'noindex, nofollow'
document.head.appendChild(robots)

async function open() {
  if (busy.value) return
  if (!/^[0-9a-f]{64}$/.test(token.value)) {
    error.value = LINK_UNAVAILABLE
    return
  }
  const current = ++request
  busy.value = true
  error.value = ''
  clearPdf()
  try {
    const signed = await reportStorage.sharedUrl(token.value)
    const file = await reportStorage.download(signed)
    if (current === request) url.value = URL.createObjectURL(file)
  } catch (failure) {
    if (current !== request) return
    // A resposta do servidor não traz a orientação.
    const unavailable = failure instanceof Error && failure.message === 'Link indisponível'
    error.value = unavailable ? LINK_UNAVAILABLE : reportError(failure, LINK_UNAVAILABLE)
  } finally {
    if (current === request) busy.value = false
  }
}
</script>

<template>
  <main class="container">
    <h1>Relatório compartilhado</h1>
    <p>
      Este link é temporário e pessoal. Não o repasse a terceiros. O relatório é um registro de dados da obra, não laudo
      técnico nem aceite.
    </p>
    <!-- aria-disabled, e não disabled: o foco do teclado continua no botão enquanto carrega. -->
    <button
      type="button"
      class="button"
      :aria-disabled="busy"
      :aria-busy="busy"
      @click="open"
    >
      {{ busy ? 'Carregando relatório…' : (url ? 'Renovar acesso' : 'Acessar relatório') }}
    </button>
    <p role="status">
      <template v-if="busy">
        Carregando PDF…
      </template>
      <template v-else-if="url">
        PDF pronto. Use o link abaixo para abrir.
      </template>
    </p>
    <a
      v-if="url"
      :href="url"
      target="_blank"
      rel="noopener noreferrer"
    >Abrir PDF (abre em nova aba)</a>
    <p role="alert">
      {{ error }}
    </p>
  </main>
</template>
