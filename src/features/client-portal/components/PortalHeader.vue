<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useSessionStore } from '@/features/auth/session'
import { config } from '@/shared/config'
import { clearPortalMediaCache } from '../storage'
import { orgInitials, safeLogoUrl } from '../theme'

const props = defineProps<{
  orgName?: string | null
  logoPath?: string | null
  clientName?: string | null
  showBack?: boolean
}>()

const router = useRouter()
const session = useSessionStore()
const logoFailed = ref(false)

watch(() => props.logoPath, () => {
  logoFailed.value = false
})

const displayOrgName = computed(() => props.orgName?.trim() || config.appName)
const initials = computed(() => orgInitials(displayOrgName.value))
const logoSrc = computed(() => (logoFailed.value ? null : safeLogoUrl(props.logoPath, config.supabaseUrl)))

async function handleSignOut() {
  clearPortalMediaCache()
  await session.signOut()
  await router.replace('/entrar')
}
</script>

<template>
  <header class="portal-header">
    <div
      class="portal-brand-bar"
      aria-hidden="true"
    />
    <div class="portal-header__inner">
      <div class="portal-brand-identity">
        <RouterLink
          v-if="showBack"
          to="/portal/obras"
          class="portal-back-link"
          aria-label="Voltar para minhas obras"
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
          <span>Obras</span>
        </RouterLink>

        <div class="portal-org-brand">
          <img
            v-if="logoSrc"
            :src="logoSrc"
            :alt="`Logotipo de ${displayOrgName}`"
            class="portal-org-logo-img"
            @error="logoFailed = true"
          >
          <div
            v-else
            class="portal-org-logo"
            aria-hidden="true"
          >
            {{ initials }}
          </div>
          <div class="portal-org-text">
            <span class="portal-org-name">{{ displayOrgName }}</span>
            <span class="portal-org-subtitle">Portal do Cliente</span>
          </div>
        </div>
      </div>

      <div class="portal-header-actions">
        <span
          v-if="clientName"
          class="portal-client-chip"
        >
          {{ clientName }}
        </span>
        <button
          type="button"
          class="portal-btn-ghost"
          @click="handleSignOut"
        >
          Sair
        </button>
      </div>
    </div>
  </header>
</template>
