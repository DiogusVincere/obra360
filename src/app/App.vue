<script setup lang="ts">
import { useRouter } from 'vue-router'
import { useSessionStore } from '@/features/auth/session'
import { config } from '@/shared/config'

const session = useSessionStore()
const router = useRouter()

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
  <RouterView />
</template>
