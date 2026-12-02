<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { supabase } from '@/services/supabase'
import { errorMessage } from '@/shared/lib/errors'

const props = defineProps<{ orgId: string; projectId: string; canEdit: boolean }>()
async function fetchLinks() {
  const [clients, members] = await Promise.all([
    supabase.from('project_clients').select('id, client_id, archived_at, clients(name)')
      .eq('organization_id', props.orgId).eq('project_id', props.projectId),
    supabase.from('project_members').select('id, profile_id, archived_at')
      .eq('organization_id', props.orgId).eq('project_id', props.projectId),
  ])
  if (clients.error) throw clients.error
  if (members.error) throw members.error
  return { clients: clients.data, members: members.data }
}
const links = ref<Awaited<ReturnType<typeof fetchLinks>>>({ clients: [], members: [] })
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
    links.value = await fetchLinks()
    const people = await supabase.from('organization_members').select('profile_id, profiles(full_name)')
      .eq('organization_id', props.orgId).eq('role', 'collaborator').eq('status', 'active')
    if (people.error) throw people.error
    members.value = people.data.map((m) => ({ id: m.profile_id, name: m.profiles?.full_name || 'Colaborador' }))
    if (props.canEdit) {
      const result = await supabase.from('clients').select('id, name').eq('organization_id', props.orgId)
        .is('archived_at', null).order('name')
      if (result.error) throw result.error
      clients.value = result.data
    }
  } catch (err) { error.value = errorMessage(err) }
}

async function setClient(id: string, archive: boolean) {
  await change(async () => {
    const link = links.value.clients.find((item) => item.client_id === id)
    const result = link
      ? await supabase.from('project_clients').update({ archived_at: archive ? new Date().toISOString() : null })
        .eq('organization_id', props.orgId).eq('project_id', props.projectId).eq('id', link.id)
      : await supabase.from('project_clients').insert({ organization_id: props.orgId, project_id: props.projectId, client_id: id })
    if (result.error) throw result.error
    clientId.value = ''
  })
}

async function setMember(id: string, archive: boolean) {
  await change(async () => {
    const link = links.value.members.find((item) => item.profile_id === id)
    const result = link
      ? await supabase.from('project_members').update({ archived_at: archive ? new Date().toISOString() : null })
        .eq('organization_id', props.orgId).eq('project_id', props.projectId).eq('id', link.id)
      : await supabase.from('project_members').insert({ organization_id: props.orgId, project_id: props.projectId, profile_id: id })
    if (result.error) throw result.error
    memberId.value = ''
  })
}

async function change(run: () => Promise<void>) {
  busy.value = true
  error.value = ''
  try { await run(); await load() }
  catch (err) { error.value = errorMessage(err) }
  finally { busy.value = false }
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
      v-if="canEdit"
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
      v-if="canEdit"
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
