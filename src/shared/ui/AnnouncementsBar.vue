<script setup lang="ts">
import { ref, watch } from 'vue'
import { isActive, listAnnouncements, type Announcement } from '@/features/platform/api'
import { myMemberships } from '@/features/organizations/api'
import { useSessionStore } from '@/features/auth/session'

// Avisos da plataforma no topo do app, só para quem tem vínculo de equipe: o cliente também passa por telas fora do
// portal (perfil). Dispensar vale só para esta aba e para o usuário que dispensou.
const session = useSessionStore()
const items = ref<Announcement[]>([])
const dismissed = ref<string[]>([])
const storageKey = (uid: string) => `obra360.avisosDispensados:${uid}`
function readDismissed(uid: string): string[] {
  try {
    const list = JSON.parse(sessionStorage.getItem(storageKey(uid)) ?? '[]') as unknown
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : []
  } catch { return [] }
}

watch(() => session.user?.id, async (uid) => {
  dismissed.value = uid ? readDismissed(uid) : []
  items.value = []
  if (!uid) return
  try {
    if (!(await myMemberships(uid)).some((m) => m.role !== 'client')) return
    const active = (await listAnnouncements()).filter((a) => isActive(a))
    if (uid === session.user?.id) items.value = active // a conta pode ter sido trocada durante a consulta
  } catch { /* sem rede: fica sem avisos */ }
}, { immediate: true })

function dismiss(id: string) {
  const uid = session.user?.id
  dismissed.value = [...dismissed.value, id]
  if (uid) sessionStorage.setItem(storageKey(uid), JSON.stringify(dismissed.value))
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
