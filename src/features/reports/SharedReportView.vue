<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { reportError, reportStorage } from './api'

const route = useRoute()
const router = useRouter()
// O token sai da barra de endereços e do histórico assim que é lido; fica só em memória nesta aba.
const token = ref('')
const url = ref('')
const error = ref('')
const busy = ref(false)
let request = 0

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
  if (!/^[0-9a-f]{64}$/.test(token.value)) {
    error.value = 'Link indisponível.'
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
    if (current === request) error.value = reportError(failure, 'Link indisponível, expirado ou revogado. Peça um novo link à construtora.')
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
    <button
      type="button"
      class="button"
      :disabled="busy"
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
