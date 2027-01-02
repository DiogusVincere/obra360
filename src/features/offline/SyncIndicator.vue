<script setup lang="ts">
// Pendências de envio do aparelho (ADR-0003): salvo no aparelho · enviando · enviado · erro (tentar de novo).
import { computed, onScopeDispose, ref, watch } from 'vue'
import { liveQuery } from 'dexie'
import { useSessionStore } from '@/features/auth/session'
import { chainedAfter, discardQuestion, isRdoOp } from '@/features/daily-reports/offline'
import type { DraftInput } from '@/features/daily-reports/api'
import { formatDateTime } from '@/shared/lib/format'
import { rememberFocus } from '@/shared/lib/focus'
import { foreignPendingCount } from './cache'
import { db, type OutboxOp } from './db'
import { offlineDbExists } from './rawDb'
import { orphanText } from './orphanText'
import { discard, flush, retry, syncState } from './sync'
import { writesBlocked } from './readOnlyMode'
import { useOutbox } from './useOutbox'

const session = useSessionStore()
const { pending, failed, stale, readFailed } = useOutbox(computed(() => session.user?.id))
const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine)
const open = ref(false)
const queueButton = ref<HTMLButtonElement>()
const actionError = ref('')
// "Tentar de novo": deu certo, o item sai da lista com o botão focado e o foco vai para o botão da fila; falhou, o item
// fica e o foco volta ao próprio botão.
async function retryOp(opId: string) {
  actionError.value = ''
  const back = rememberFocus(() => queueButton.value)
  try { await retry(opId) } catch {
    actionError.value = 'Não foi possível tentar de novo agora. O envio continua guardado no aparelho; confira o espaço livre e tente de novo.'
    await back()
    return
  }
  // A lista vem do aparelho (liveQuery) e se atualiza depois: espera o item sair dela (até 2 s) antes de devolver o foco.
  if (failed.value.some((op) => op.op_id === opId)) {
    await new Promise<void>((resolve) => {
      const done = () => { stop(); clearTimeout(limit); resolve() }
      const stop = watch(failed, done)
      const limit = setTimeout(done, 2000)
    })
  }
  await back()
}
async function discardOp(opId: string) {
  actionError.value = ''
  try { await discard(opId) }
  catch { actionError.value = 'Não foi possível descartar agora. Nada foi descartado: o envio continua guardado no aparelho.' }
}
function askDiscard(op: OutboxOp) {
  const question = isRdoOp(op) ? discardQuestion(chainedAfter(pending.value, op).length > 0)
    : `Descartar “${op.label}”? O item será apagado deste aparelho e não poderá ser recuperado.${
      op.type === 'attachment.upload' ? ' Se a foto estiver em um RDO, desvincule-a lá também.' : ''}`
  if (window.confirm(question)) void discardOp(op.op_id)
}
// Pendências de outra pessoa neste aparelho: não são enviadas com esta sessão; só avisamos.
const foreign = ref(0)
watch(() => session.user?.id, async (uid, _old, onCleanup) => {
  let stale = false
  onCleanup(() => { stale = true })
  const count = uid ? await foreignPendingCount(uid) : 0
  if (!stale) foreign.value = count
}, { immediate: true })
// Sem usuário ativo (sessão vencida ou ainda não entrou): só avisa que há envios guardados, sem mostrar o conteúdo.
const deviceCount = ref(0)
let countSub: { unsubscribe(): void } | null = null
watch(() => session.user?.id, async (uid, _old, onCleanup) => {
  let stale = false
  onCleanup(() => { stale = true; countSub?.unsubscribe(); countSub = null })
  deviceCount.value = 0
  // Não cria o banco local em aparelho que nunca guardou nada.
  if (uid || !(await offlineDbExists()) || stale) return
  countSub = liveQuery(() => db.outbox.count()).subscribe({ next: (n) => { deviceCount.value = n }, error: () => { deviceCount.value = 0 } })
}, { immediate: true })
const orphanNotice = computed(() => session.ready && !session.user && deviceCount.value > 0)
const setOnline = () => { online.value = navigator.onLine }
window.addEventListener('online', setOnline)
window.addEventListener('offline', setOnline)
// "Tudo enviado" aparece por 10 s depois de cada envio (Date.now() não é reativo dentro de computed).
const justSent = ref(false)
let sentTimer: ReturnType<typeof setTimeout> | null = null
watch(() => syncState.lastSentAt, (at) => {
  if (sentTimer) clearTimeout(sentTimer)
  justSent.value = at > 0
  if (at > 0) sentTimer = setTimeout(() => { justSent.value = false }, 10_000)
})
onScopeDispose(() => {
  window.removeEventListener('online', setOnline)
  window.removeEventListener('offline', setOnline)
  if (sentTimer) clearTimeout(sentTimer)
  countSub?.unsubscribe()
})

const status = computed(() => {
  if (readFailed.value) return 'Não foi possível ler os envios guardados neste aparelho. Recarregue a página; nada foi apagado.'
  if (failed.value.length) return `${failed.value.length} ${failed.value.length === 1 ? 'envio com erro' : 'envios com erro'}`
  if (syncState.sending) return `Enviando ${pending.value.length}…`
  if (pending.value.length) {
    return `${pending.value.length} ${pending.value.length === 1 ? 'item salvo' : 'itens salvos'} no aparelho`
  }
  if (syncState.sentCount && justSent.value) return 'Tudo enviado'
  return ''
})
const visible = computed(() => !online.value || !!status.value || syncState.sessionExpired || foreign.value > 0)
</script>

<template>
  <div
    role="status"
    aria-live="polite"
  >
    <div
      v-if="orphanNotice"
      class="sync-bar sync-erro"
      data-testid="sync-indicator-orfao"
    >
      <span>
        {{ orphanText(deviceCount) }}
      </span>
    </div>
  </div>
  <div
    v-if="visible && session.user && !orphanNotice"
    class="sync-bar"
    :class="{ 'sync-erro': failed.length || stale || syncState.sessionExpired || readFailed }"
    role="status"
    aria-live="polite"
    data-testid="sync-indicator"
  >
    <span v-if="!online">Sem conexão.</span>
    <span v-if="status">{{ status }}</span>
    <span v-if="!online && pending.length">Serão enviados quando a internet voltar, com o app aberto.</span>
    <span v-if="syncState.sessionExpired">Sua sessão expirou: entre de novo para enviar. Nada foi perdido.</span>
    <span v-if="syncState.persistDenied && pending.length">
      O navegador pode apagar os itens salvos se o app ficar dias sem uso. Instale o app ou envie assim que puder.
    </span>
    <span v-if="foreign">
      Há {{ foreign }} {{ foreign === 1 ? 'envio' : 'envios' }} de outra pessoa neste aparelho, aguardando o login dela.
    </span>
    <span v-if="stale">Há itens esperando envio há mais de 24 horas. Abra o app com internet.</span>
    <span
      v-if="actionError"
      role="alert"
    >{{ actionError }}</span>
    <button
      v-if="pending.length || failed.length"
      ref="queueButton"
      type="button"
      class="link"
      :aria-expanded="open"
      @click="open = !open"
    >
      {{ open ? 'Ocultar' : 'Ver' }}
    </button>
    <button
      v-if="online && pending.length && !syncState.sending"
      type="button"
      class="link"
      :disabled="writesBlocked"
      @click="flush({ force: true })"
    >
      Enviar agora
    </button>
    <ul
      v-if="open"
      class="sync-list"
    >
      <li
        v-for="op in [...failed, ...pending]"
        :key="op.op_id"
      >
        <span>{{ op.label }}</span>
        <span class="muted"> · salvo em {{ formatDateTime(op.created_at_device) }}</span>
        <template v-if="op.status === 'error'">
          <span class="sync-motivo"> · erro: {{ op.last_error }}</span>
          <RouterLink
            v-if="isRdoOp(op)"
            class="link"
            :to="{ path: `/org/${op.org_id}/obras/${op.project_id}/rdo`, query: { date: (op.payload as DraftInput).date } }"
          >
            Ver dados locais do RDO
          </RouterLink>
          <button
            v-if="isRdoOp(op)"
            type="button"
            class="link"
            :disabled="writesBlocked"
            @click="askDiscard(op)"
          >
            Descartar dados locais
          </button>
          <template v-else>
            <button
              type="button"
              class="link"
              :disabled="writesBlocked"
              @click="retryOp(op.op_id)"
            >
              Tentar de novo
            </button>
            <button
              type="button"
              class="link"
              :disabled="writesBlocked"
              @click="askDiscard(op)"
            >
              Descartar
            </button>
          </template>
        </template>
        <span
          v-else-if="op.last_error"
          class="muted"
        > · última tentativa: {{ op.last_error }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.sync-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.75rem;
  padding: 0.5rem clamp(1rem, 3vw, 2rem);
  background: var(--nanquim-claro);
  border-bottom: 1px solid var(--linha);
  font-size: 0.9375rem;
}
.sync-erro { background: var(--aviso-fundo); color: var(--aviso); }
.sync-list { flex-basis: 100%; margin: 0.25rem 0 0; padding-left: 1.25rem; }
.sync-motivo { color: var(--erro); }
</style>
