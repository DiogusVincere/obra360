<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { isPlatformAdmin } from '@/features/platform/api'
import AnnouncementsBar from '@/shared/ui/AnnouncementsBar.vue'
import SyncIndicator from '@/features/offline/SyncIndicator.vue'
import UpdateBanner from './UpdateBanner.vue'
import { needRefresh, reloadBlocked } from './pwa'
import { useSessionStore } from '@/features/auth/session'
import { config } from '@/shared/config'
import { useOutbox } from '@/features/offline/useOutbox'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()
const isPortal = computed(() => route.meta.portal === true)
const platform = ref(false)
watch(() => session.user?.id, async (uid) => {
  platform.value = uid ? await isPlatformAdmin() : false
}, { immediate: true })

// Portal (e a rota ainda não resolvida) não consulta nem cria o banco offline.
const { ops } = useOutbox(computed(() => (route.matched.length && !isPortal.value ? session.user?.id : null)))
async function signOut() {
  // Sair não apaga a fila: os itens ficam no aparelho e são enviados no próximo login desta pessoa.
  if (ops.value.length && !window.confirm(`Há ${ops.value.length} ${ops.value.length === 1 ? 'item' : 'itens'} ainda não `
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
        @click="signOut"
      >
        Sair
      </button>
    </div>
  </header>
  <UpdateBanner v-if="needRefresh || reloadBlocked" />
  <!-- Só depois de a rota resolver: antes dela, a rota inicial "/" faria o portal abrir o banco offline. -->
  <SyncIndicator v-if="route.matched.length && !isPortal" />
  <AnnouncementsBar v-if="!isPortal" />
  <RouterView />
</template>
