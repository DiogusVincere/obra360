<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { loadUpdateBanner, needRefresh, reloadBlocked, reloading } from './pwa'
import { useSessionStore } from '@/features/auth/session'
import { config } from '@/shared/config'
import { pendingOpsCount, queueStarted } from '@/features/offline/lazy'
import { switching } from '@/features/auth/transition'
import LoadFailureNotice from './LoadFailureNotice.vue'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()
const isPortal = computed(() => route.meta.portal === true)
const platform = ref(false)
const overlayRef = ref<HTMLElement | null>(null)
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

// Indicador da fila só depois de ela ser ligada (lazy.ts) e fora do portal: o cliente não baixa o Dexie (PERF-02a).
const SyncIndicator = defineAsyncComponent(() => import('@/features/offline/SyncIndicator.vue'))
// Fora da entrada do app, para não pesar no portal (limite em bundle-budget.json).
const AnnouncementsBar = defineAsyncComponent(() => import('@/shared/ui/AnnouncementsBar.vue'))
const UpdateBanner = defineAsyncComponent(loadUpdateBanner)
const signingOut = ref(false)
async function signOut() {
  if (signingOut.value) return
  signingOut.value = true
  try {
    const uid = session.user?.id
    // null = não deu para conferir (chunk da fila indisponível): pergunta do mesmo jeito, sem esconder o aviso.
    const count = uid ? await pendingOpsCount(uid).catch(() => null) : 0
    // Sair não apaga a fila: os itens ficam no aparelho e são enviados no próximo login desta pessoa.
    if (count === null && !window.confirm('Não foi possível conferir se há itens ainda não enviados neste aparelho. '
      + 'Se houver, eles ficam guardados até você entrar de novo. Sair mesmo assim?')) return
    if (count && !window.confirm(`Há ${count} ${count === 1 ? 'item ainda não enviado. Ele fica guardado'
      : 'itens ainda não enviados. Eles ficam guardados'} neste aparelho até você entrar de novo. Sair mesmo assim?`)) return
    await session.signOut()
    await router.replace('/entrar')
  } finally {
    signingOut.value = false
  }
}
</script>

<template>
  <div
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
    {{ switching ? 'Trocando de conta…' : reloading ? 'Atualizando o app…' : '' }}
  </div>
  <div
    v-if="switching"
    ref="overlayRef"
    class="switching-overlay"
    tabindex="-1"
    aria-busy="true"
  >
    Trocando de conta…
  </div>
</template>

<style scoped>
.app-switching { visibility: hidden; }
.switching-overlay {
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  background: var(--fundo, #fff);
  color: var(--nanquim, #111);
  font-size: 1.125rem;
  z-index: 2147483647;
  pointer-events: all;
  outline: none;
}
</style>
