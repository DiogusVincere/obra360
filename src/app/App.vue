<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { isPlatformAdmin } from '@/features/platform/api'
import AnnouncementsBar from '@/shared/ui/AnnouncementsBar.vue'
import { useSessionStore } from '@/features/auth/session'
import { config } from '@/shared/config'

const session = useSessionStore()
const router = useRouter()
const platform = ref(false)
watch(() => session.user?.id, async (uid) => {
  platform.value = uid ? await isPlatformAdmin() : false
}, { immediate: true })

async function signOut() {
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
  <AnnouncementsBar />
  <RouterView />
</template>
