<script setup lang="ts">
// Obras guardadas no aparelho (OFFLINE-03): caminho até o RDO e a EAP quando o servidor não responde.
import { computed, onMounted, shallowRef } from 'vue'
import { useSessionStore } from '@/features/auth/session'
import type { SavedProject } from './cache'
import { offlineDbState } from './rawDb'
import { formatDateTime } from '@/shared/lib/format'

/** orgId e projectId filtram a lista; waiting: o servidor ainda pode responder, então não explica a lista vazia. */
const props = defineProps<{ orgId?: string; projectId?: string; waiting?: boolean }>()
const session = useSessionStore()
// null: ainda não se sabe (ou não deu para saber) o que há no aparelho.
const projects = shallowRef<SavedProject[] | null>(null)
const emptyText = computed(() => props.projectId ? 'Esta obra não está guardada neste aparelho.'
  : props.orgId ? 'Nenhuma obra desta empresa guardada neste aparelho.' : 'Nenhuma obra guardada neste aparelho.')

onMounted(async () => {
  const uid = session.user?.id
  try {
    // Só abre o banco que já existe: o aparelho do cliente continua sem ele, e na dúvida nada aparece.
    const state = await offlineDbState()
    if (!uid || state === 'incerto') return
    const saved = state === 'sim' ? await (await import('./cache')).listSavedProjects(uid) : []
    projects.value = saved.filter((p) => (!props.orgId || p.orgId === props.orgId) && (!props.projectId || p.projectId === props.projectId))
  } catch { /* banco ou código indisponível: fica o aviso de erro da própria tela */ }
})
</script>

<template>
  <section
    v-if="projects?.length"
    aria-labelledby="obras-guardadas-titulo"
  >
    <h2 id="obras-guardadas-titulo">
      {{ projectId ? 'Obra guardada neste aparelho' : 'Obras guardadas neste aparelho' }}
    </h2>
    <p
      class="warning"
      role="status"
    >
      Sem resposta do servidor. Mostrando o que está guardado neste aparelho. Pode estar desatualizado.
    </p>
    <ul class="list">
      <li
        v-for="p in projects"
        :key="p.projectId"
      >
        <strong class="row-main">{{ p.name }}</strong>
        <div
          v-if="p.rdoSavedAt"
          class="row-aside"
        >
          <RouterLink
            class="button"
            :to="`/org/${p.orgId}/obras/${p.projectId}/rdo`"
          >
            RDO<span class="sr-only"> da obra {{ p.name }}</span>
          </RouterLink>
          <span class="row-meta">salvo em {{ formatDateTime(p.rdoSavedAt) }}</span>
        </div>
        <div
          v-if="p.wbsSavedAt"
          class="row-aside"
        >
          <RouterLink
            class="button button-secondary"
            :to="`/org/${p.orgId}/obras/${p.projectId}/eap`"
          >
            EAP (serviços da obra)<span class="sr-only"> {{ p.name }}</span>
          </RouterLink>
          <span class="row-meta">salvo em {{ formatDateTime(p.wbsSavedAt) }}</span>
        </div>
      </li>
    </ul>
  </section>
  <p
    v-else-if="projects && !waiting"
    role="status"
  >
    {{ emptyText }} Abra o RDO ou a EAP da obra ao menos uma vez com internet.
  </p>
</template>
