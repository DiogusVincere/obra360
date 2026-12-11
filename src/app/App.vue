<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { isPlatformAdmin } from '@/features/platform/api'
import AnnouncementsBar from '@/shared/ui/AnnouncementsBar.vue'
import { useSessionStore } from '@/features/auth/session'
import { config } from '@/shared/config'
import { pendingOpsCount } from '@/features/offline/lazy'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()
const isPortal = computed(() => route.meta.portal === true)
const platform = ref(false)
// O portal do cliente não consulta permissão de plataforma (uma ida ao servidor a menos no caminho do LCP).
watch([() => session.user?.id, isPortal], async ([uid, portal]) => {
  platform.value = uid && !portal ? await isPlatformAdmin() : false
}, { immediate: true })

// Indicador da fila só nas telas da equipe; o portal do cliente não baixa o Dexie (PERF-02a).
const SyncIndicator = defineAsyncComponent(() => import('@/features/offline/SyncIndicator.vue'))
async function signOut() {
  const uid = session.user?.id
  const count = uid ? await pendingOpsCount(uid).catch(() => 0) : 0
  // Sair não apaga a fila: os itens ficam no aparelho e são enviados no próximo login desta pessoa.
  if (count && !window.confirm(`Há ${count} ${count === 1 ? 'item' : 'itens'} ainda não `
    + 'enviados. Eles ficam guardados neste aparelho até você entrar de novo. Sair mesmo assim?')) return
  await session.signOut()
  await router.replace('/entrar')
}
</script>

<template>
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
      <span class="email">{{ session.user.email }}</span>
      <button
        type="button"
        class="link"
        @click="signOut"
      >
        Sair
      </button>
    </div>
  </header>
  <SyncIndicator v-if="!isPortal" />
  <AnnouncementsBar v-if="!isPortal" />
  <RouterView />
</template>
