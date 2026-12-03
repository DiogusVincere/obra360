<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { isPlatformAdmin } from '@/features/platform/api'
import AnnouncementsBar from '@/shared/ui/AnnouncementsBar.vue'
import SyncIndicator from '@/features/offline/SyncIndicator.vue'
import { useSessionStore } from '@/features/auth/session'
import { config } from '@/shared/config'
import { useOutbox } from '@/features/offline/useOutbox'

const session = useSessionStore()
const router = useRouter()
const platform = ref(false)
watch(() => session.user?.id, async (uid) => {
  platform.value = uid ? await isPlatformAdmin() : false
}, { immediate: true })

const { ops } = useOutbox(computed(() => session.user?.id))
async function signOut() {
  // Sair não apaga a fila: os itens ficam no aparelho e são enviados no próximo login desta pessoa.
  if (ops.value.length && !window.confirm(`Há ${ops.value.length} ${ops.value.length === 1 ? 'item' : 'itens'} ainda não `
    + 'enviados. Eles ficam guardados neste aparelho até você entrar de novo. Sair mesmo assim?')) return
  await session.signOut()
  await router.replace('/entrar')
}
</script>

<template>
  <header class="topbar">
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
  <SyncIndicator />
  <AnnouncementsBar />
  <RouterView />
</template>
