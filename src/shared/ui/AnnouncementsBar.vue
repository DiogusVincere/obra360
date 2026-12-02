<script setup lang="ts">
import { ref, watch } from 'vue'
import { isActive, listAnnouncements, type Announcement } from '@/features/platform/api'
import { useSessionStore } from '@/features/auth/session'

// Avisos da plataforma no topo do app. Dispensar vale só para esta aba.
const session = useSessionStore()
const items = ref<Announcement[]>([])
const dismissed = ref<string[]>(JSON.parse(sessionStorage.getItem('obra360.avisosDispensados') ?? '[]') as string[])

watch(() => session.user?.id, async (uid) => {
  items.value = uid ? (await listAnnouncements().catch(() => [])).filter((a) => isActive(a)) : []
}, { immediate: true })

function dismiss(id: string) {
  dismissed.value = [...dismissed.value, id]
  sessionStorage.setItem('obra360.avisosDispensados', JSON.stringify(dismissed.value))
}
</script>

<template>
  <div
    v-for="a in items.filter((i) => !dismissed.includes(i.id))"
    :key="a.id"
    class="announce"
    :class="{ 'announce-warning': a.level === 'warning' }"
    role="status"
  >
    <p><strong>{{ a.title }}.</strong> {{ a.body }}</p>
    <button
      type="button"
      class="link"
      :aria-label="`Dispensar aviso: ${a.title}`"
      @click="dismiss(a.id)"
    >
      Dispensar
    </button>
  </div>
</template>
