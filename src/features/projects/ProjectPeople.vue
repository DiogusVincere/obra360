<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { rememberFocus } from '@/shared/lib/focus'
import { errorMessage } from '@/shared/lib/errors'
import { savedButNotReloaded } from '@/shared/lib/reload'
import {
  listAvailableProjectClients, listAvailableProjectMembers, listProjectLinks, setProjectClient, setProjectMember,
  setProjectMemberCanUpdate,
} from './api'

// archived: obra arquivada. Vincular e mudar permissão ficam bloqueados; desvincular continua (revogar acesso é permitido pelo banco, LGPD).
const props = defineProps<{ orgId: string; projectId: string; canEdit: boolean; archived?: boolean }>()
const links = ref<Awaited<ReturnType<typeof listProjectLinks>>>({ clients: [], members: [] })
const clients = ref<{ id: string; name: string }[]>([])
const members = ref<{ id: string; name: string }[]>([])
const clientId = ref('')
const memberId = ref('')
const error = ref('')
const busy = ref(false)
const activeClients = computed(() => links.value.clients.filter((link) => !link.archived_at))
const activeMembers = computed(() => links.value.members.filter((link) => !link.archived_at))

async function load() {
  try {
    ;[links.value, members.value, clients.value] = await Promise.all([
      listProjectLinks(props.orgId, props.projectId),
      listAvailableProjectMembers(props.orgId),
      props.canEdit ? listAvailableProjectClients(props.orgId) : Promise.resolve([]),
    ])
    return true
  } catch (err) { error.value = errorMessage(err); return false }
}

async function setClient(id: string, archive: boolean) {
  await change(async () => {
    const link = links.value.clients.find((item) => item.client_id === id)
    await setProjectClient(props.orgId, props.projectId, id, link?.id, archive)
    clientId.value = ''
  })
}

async function setMember(id: string, archive: boolean) {
  await change(async () => {
    const link = links.value.members.find((item) => item.profile_id === id)
    await setProjectMember(props.orgId, props.projectId, id, link?.id, archive)
    memberId.value = ''
  })
}

async function toggleProgress(linkId: string, event: Event) {
  const box = event.target as HTMLInputElement
  const value = box.checked
  // Recusado: a caixa volta ao que estava (o :checked não muda e o Vue não a corrige sozinho). Gravado, ela fica como a
  // pessoa pôs, mesmo que a releitura da lista tenha falhado e `links` ainda tenha o valor velho.
  if (!await change(() => setProjectMemberCanUpdate(props.orgId, props.projectId, linkId, value))) box.checked = !value
}

/** `true` quando a gravação foi aceita (mesmo que a releitura da lista tenha falhado). */
async function change(run: () => Promise<void>): Promise<boolean> {
  const back = rememberFocus()
  busy.value = true
  error.value = ''
  try { await run(); if (!await load()) error.value = savedButNotReloaded('Vínculo gravado.'); return true }
  catch (err) { error.value = errorMessage(err); return false }
  finally { busy.value = false; await back() }
}

watch([() => props.orgId, () => props.projectId, () => props.canEdit], load, { immediate: true })
</script>

<template>
  <section>
    <h2>Vínculos da obra</h2>
    <p
      v-if="error"
      class="error"
      role="alert"
    >
      {{ error }}
    </p>
    <h3>Clientes</h3>
    <p v-if="!activeClients.length">
      Nenhum cliente vinculado.
    </p>
    <ul
      v-else
      class="list"
    >
      <li
        v-for="link in activeClients"
        :key="link.id"
      >
        <strong class="row-main">{{ link.clients?.name ?? 'Cliente' }}</strong>
        <button
          v-if="canEdit"
          class="button-secondary"
          type="button"
          :disabled="busy"
          @click="setClient(link.client_id, true)"
        >
          Desvincular
        </button>
      </li>
    </ul>
    <form
      v-if="canEdit && !archived"
      :inert="busy || undefined"
      @submit.prevent="setClient(clientId, false)"
    >
      <label>Cliente a vincular
        <select
          v-model="clientId"
          required
        >
          <option value="">Selecione</option>
          <option
            v-for="client in clients.filter((c) => !activeClients.some((l) => l.client_id === c.id))"
            :key="client.id"
            :value="client.id"
          >{{ client.name }}</option>
        </select>
      </label>
      <button :disabled="busy || !clientId">
        Vincular cliente
      </button>
    </form>
    <h3>Colaboradores</h3>
    <p v-if="!activeMembers.length">
      Nenhum colaborador atribuído.
    </p>
    <ul
      v-else
      class="list"
    >
      <li
        v-for="link in activeMembers"
        :key="link.id"
      >
        <strong class="row-main">{{ members.find((member) => member.id === link.profile_id)?.name ?? 'Colaborador' }}</strong>
        <label
          v-if="canEdit && !archived"
          class="check"
        >
          <input
            type="checkbox"
            :checked="link.can_update_services"
            :disabled="busy"
            :aria-label="`Pode lançar progresso e fotos: ${members.find((member) => member.id === link.profile_id)?.name ?? 'Colaborador'}`"
            @change="toggleProgress(link.id, $event)"
          >
          Pode lançar progresso e fotos
        </label>
        <span
          v-else-if="link.can_update_services"
          class="tag tag-ok"
        >Lança progresso e fotos</span>
        <button
          v-if="canEdit"
          class="button-secondary"
          type="button"
          :disabled="busy"
          @click="setMember(link.profile_id, true)"
        >
          Desvincular
        </button>
      </li>
    </ul>
    <form
      v-if="canEdit && !archived"
      :inert="busy || undefined"
      @submit.prevent="setMember(memberId, false)"
    >
      <label>Colaborador a atribuir
        <select
          v-model="memberId"
          required
        >
          <option value="">Selecione</option>
          <option
            v-for="member in members.filter((m) => !activeMembers.some((l) => l.profile_id === m.id))"
            :key="member.id"
            :value="member.id"
          >{{ member.name }}</option>
        </select>
      </label>
      <button :disabled="busy || !memberId">
        Atribuir colaborador
      </button>
    </form>
  </section>
</template>
