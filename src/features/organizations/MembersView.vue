<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  createInvitation, listInvitations, listMembers, myPermissions, revokeInvitation, setCanValidate,
  validationWarning, type MemberRole, type MyPermissions,
} from './api'
import { useSessionStore } from '@/features/auth/session'
import { errorMessage } from '@/shared/lib/errors'
import { formatDateTime, ROLE_LABELS } from '@/shared/lib/format'

const props = defineProps<{ orgId: string }>()
const members = ref<Awaited<ReturnType<typeof listMembers>>>([])
const invitations = ref<Awaited<ReturnType<typeof listInvitations>>>([])
const email = ref('')
const role = ref<MemberRole>('collaborator')
const lastLink = ref('')
const error = ref('')
const session = useSessionStore()
const me = ref<MyPermissions | null>(null)
// Só controla a interface; quem decide é o banco (RLS + guard_member_change).
const canManage = computed(() => me.value?.canManageUsers === true)

async function load() {
  const uid = session.user?.id
  me.value = uid ? await myPermissions(props.orgId, uid) : null
  members.value = await listMembers(props.orgId)
  invitations.value = canManage.value ? await listInvitations(props.orgId).catch(() => []) : []
}
onMounted(() => load().catch((e) => (error.value = errorMessage(e))))

async function invite() {
  error.value = ''
  try {
    const inv = await createInvitation(props.orgId, email.value, role.value)
    lastLink.value = inv.link
    email.value = ''
    await load()
  } catch (e) {
    error.value = errorMessage(e)
  }
}

async function revoke(id: string) {
  try {
    await revokeInvitation(id)
    await load()
  } catch (e) {
    error.value = errorMessage(e)
  }
}

async function toggleValidate(id: string, event: Event) {
  const value = (event.target as HTMLInputElement).checked
  error.value = ''
  try {
    await setCanValidate(id, value)
  } catch (e) {
    error.value = errorMessage(e)
  }
  await load()
}

function inviteStatus(i: (typeof invitations.value)[number]): string {
  if (i.revoked_at) return 'Cancelado'
  if (i.used_at) return 'Aceito'
  if (new Date(i.expires_at) <= new Date()) return 'Expirado'
  return `Válido até ${formatDateTime(i.expires_at)}`
}

function selectAll(event: Event) {
  (event.target as HTMLInputElement).select()
}
</script>

<template>
  <main class="page">
    <h1>Equipe e clientes</h1>
    <p
      v-if="error"
      role="alert"
      class="error"
    >
      {{ error }}
    </p>

    <section>
      <h2>Membros</h2>
      <ul class="list">
        <li
          v-for="m in members"
          :key="m.id"
        >
          <strong>{{ m.profiles?.full_name || '(sem nome)' }}</strong> — {{ ROLE_LABELS[m.role] }}
          <span v-if="m.status !== 'active'">({{ m.status }})</span>
          <label v-if="canManage && m.id !== me?.memberId && (m.role === 'engineer' || m.role === 'admin')">
            <input
              type="checkbox"
              :checked="m.can_validate"
              @change="toggleValidate(m.id, $event)"
            >
            Pode validar tecnicamente
          </label>
          <p
            v-if="validationWarning(m.profiles, m.can_validate)"
            class="warning"
          >
            {{ validationWarning(m.profiles, m.can_validate) }}
          </p>
        </li>
      </ul>
    </section>

    <section v-if="canManage">
      <h2>Convidar</h2>
      <form @submit.prevent="invite">
        <label for="inv-email">E-mail</label>
        <input
          id="inv-email"
          v-model="email"
          type="email"
          required
        >
        <label for="inv-role">Papel</label>
        <select
          id="inv-role"
          v-model="role"
        >
          <option value="engineer">
            {{ ROLE_LABELS.engineer }}
          </option>
          <option value="collaborator">
            {{ ROLE_LABELS.collaborator }}
          </option>
          <option value="client">
            {{ ROLE_LABELS.client }}
          </option>
          <option value="admin">
            {{ ROLE_LABELS.admin }}
          </option>
        </select>
        <button type="submit">
          Gerar convite
        </button>
      </form>
      <div
        v-if="lastLink"
        class="notice"
        role="status"
      >
        <p>Link de uso único, válido por 72 h. Ele só aparece agora: envie por WhatsApp ou e-mail.</p>
        <input
          :value="lastLink"
          readonly
          aria-label="Link do convite"
          @focus="selectAll"
        >
      </div>
      <ul class="list">
        <li
          v-for="i in invitations"
          :key="i.id"
        >
          {{ i.email }} — {{ ROLE_LABELS[i.role] }} — {{ inviteStatus(i) }}
          <button
            v-if="!i.used_at && !i.revoked_at"
            type="button"
            @click="revoke(i.id)"
          >
            Cancelar
          </button>
        </li>
      </ul>
    </section>
  </main>
</template>
