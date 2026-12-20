<script setup lang="ts">
import { hasOpenEdits } from '@/shared/lib/unsavedEdits'
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { loadUpdateBanner, needRefresh, reloadBlocked, reloading } from './pwa'
import { useSessionStore } from '@/features/auth/session'
import { config } from '@/shared/config'
import { pendingOpsCount, queueStarted } from '@/features/offline/lazy'
import { leavePage, leaving, stuckUrl, switching } from '@/features/auth/transition'
import LoadFailureNotice from './LoadFailureNotice.vue'

const session = useSessionStore()
const route = useRoute()
const isPortal = computed(() => route.meta.portal === true)
const platform = ref(false)
const overlayRef = ref<HTMLElement | null>(null)
// "Sessão encerrada" vale para quem saiu e para sessão vencida. Função, não computed: a rede é conferida de novo a cada tentativa.
const switchingText = () => !stuckUrl.value ? 'Trocando de conta…'
  : (stuckUrl.value === '/entrar' ? 'Sessão encerrada. ' : 'A conta mudou neste aparelho. ')
    + (navigator.onLine ? 'A entrada ainda não abriu.' : 'Sem internet para abrir a entrada.')
// O resto da tela fica inerte: o foco vai para a sobreposição, senão cai no body.
watch(switching, async (on) => { if (on) { await nextTick(); overlayRef.value?.focus() } })
// O portal do cliente não consulta permissão de plataforma; antes de a rota resolver, também não. Resposta de uma
// consulta antiga (outro usuário, rota já trocada) é descartada.
let platformRequest = 0
watch([() => session.user?.id, isPortal, () => route.matched.length > 0], async ([uid, portal, resolved]) => {
  const request = ++platformRequest
  if (!uid || portal || !resolved) { platform.value = false; return }
  const admin = await import('@/features/platform/api').then((m) => m.isPlatformAdmin()).catch(() => false)
  if (request === platformRequest) platform.value = admin
}, { immediate: true })

// Indicador da fila (e faixa de só leitura) só depois de ela ser ligada (lazy.ts) e fora do portal: o cliente não baixa
// o Dexie (PERF-02a).
const SyncIndicator = defineAsyncComponent(() => import('@/features/offline/SyncIndicator.vue'))
const ReadOnlyBanner = defineAsyncComponent(() => import('@/features/offline/ReadOnlyBanner.vue'))
// Fora da entrada do app, para não pesar no portal (limite em bundle-budget.json).
const AnnouncementsBar = defineAsyncComponent(() => import('@/shared/ui/AnnouncementsBar.vue'))
const UpdateBanner = defineAsyncComponent(loadUpdateBanner)
const signingOut = ref(false)
async function signOut() {
  if (signingOut.value) return
  signingOut.value = true
  try {
    // O RDO e o adendo são guardados na saída; o resto do que está digitado se perde: o texto vale para os dois casos.
    if (hasOpenEdits() && !window.confirm('Há alterações nesta tela que ainda não foram salvas. O que não puder ser guardado '
      + 'neste aparelho será descartado. Sair mesmo assim?')) return
    const uid = session.user?.id
    // null = não deu para conferir (chunk da fila indisponível): pergunta do mesmo jeito, sem esconder o aviso.
    const count = uid ? await pendingOpsCount(uid).catch(() => null) : 0
    // Sair não apaga a fila: os itens ficam no aparelho e são enviados no próximo login desta pessoa.
    if (count === null && !window.confirm('Não foi possível conferir se há itens ainda não enviados neste aparelho. '
      + 'Se houver, eles ficam guardados até você entrar de novo. Sair mesmo assim?')) return
    if (count && !window.confirm(`Há ${count} ${count === 1 ? 'item ainda não enviado. Ele fica guardado'
      : 'itens ainda não enviados. Eles ficam guardados'} neste aparelho até você entrar de novo. Sair mesmo assim?`)) return
    await session.signOut()
  } finally {
    signingOut.value = false
  }
}
</script>

<template>
  <!-- A página não trocou (stuckUrl): a tela da conta anterior sai do documento de vez, não fica só oculta. -->
  <div
    v-if="!stuckUrl"
    :inert="switching || reloading || undefined"
    :aria-hidden="switching || undefined"
    :class="{ 'app-switching': switching }"
  >
    <LoadFailureNotice />
    <header
      v-if="!isPortal"
      class="topbar"
    >
      <RouterLink
        to="/"
        class="brand"
      >
        {{ config.appName }}
      </RouterLink>
      <div
        v-if="session.user"
        class="topbar-user"
      >
        <RouterLink
          v-if="platform"
          to="/dev"
          class="topbar-link"
        >
          Plataforma
        </RouterLink>
        <RouterLink
          to="/perfil"
          class="topbar-link"
        >
          Meu perfil
        </RouterLink>
        <span class="email">{{ session.user.email }}</span>
        <button
          type="button"
          class="link"
          :disabled="signingOut"
          :aria-busy="signingOut"
          @click="signOut"
        >
          Sair
        </button>
      </div>
    </header>
    <UpdateBanner v-if="needRefresh || reloadBlocked" />
    <!-- route.matched: com a rota ainda vazia não se sabe se é portal; nada da equipe monta antes disso (PERF-02a). -->
    <ReadOnlyBanner v-if="(queueStarted || session.readOnly) && route.matched.length && !isPortal" />
    <SyncIndicator v-if="queueStarted && route.matched.length && !isPortal" />
    <AnnouncementsBar v-if="route.matched.length && !isPortal" />
    <!-- Outra empresa ou obra é outra tela: sem a chave, o texto digitado em uma passaria para a outra. -->
    <RouterView :key="`${route.params.orgId}/${route.params.projectId}`" />
  </div>
  <div
    class="sr-only"
    role="status"
    aria-live="assertive"
    aria-atomic="true"
  >
    {{ switching ? switchingText() : reloading ? 'Atualizando o app…' : '' }}
  </div>
  <div
    v-if="switching"
    ref="overlayRef"
    class="switching-overlay"
    tabindex="-1"
    :aria-busy="!stuckUrl || leaving"
  >
    <p>{{ switchingText() }}</p>
    <button
      v-if="stuckUrl"
      type="button"
      :aria-disabled="leaving"
      @click="leaving || leavePage(stuckUrl)"
    >
      {{ leaving ? 'Tentando…' : 'Tentar novamente' }}
    </button>
  </div>
</template>

<style scoped>
.app-switching { visibility: hidden; }
.switching-overlay {
  position: fixed;
  inset: 0;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 1rem;
  padding: 1rem;
  text-align: center;
  background: var(--fundo, #fff);
  color: var(--nanquim, #111);
  font-size: 1.125rem;
  z-index: 2147483647;
  pointer-events: all;
  outline: none;
}
</style>
