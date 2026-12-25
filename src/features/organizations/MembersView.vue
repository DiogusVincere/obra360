<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  createInvitation, getOrganization, listInvitations, listMembers, myPermissions, revokeInvitation, setCanValidate, setMemberStatus,
  validationWarning, type MemberRole, type MyPermissions,
} from './api'
import { useSessionStore } from '@/features/auth/session'
import { canOfferValidate, defaultCanValidate, inviteExpiryLabel } from './rules'
import { errorMessage, isLostResponse } from '@/shared/lib/errors'
import { NEW_LINK_HINT, trackOpenLink, trackUnsavedEdits } from '@/shared/lib/unsavedEdits'
import { rememberFocus } from '@/shared/lib/focus'
import { formatDateTime, ROLE_LABELS } from '@/shared/lib/format'
import ConfirmDialog from '@/shared/ui/ConfirmDialog.vue'
import PageStamp from '@/shared/ui/PageStamp.vue'

const props = defineProps<{ orgId: string }>()
const members = ref<Awaited<ReturnType<typeof listMembers>>>([])
const invitations = ref<Awaited<ReturnType<typeof listInvitations>>>([])
const email = ref('')
trackUnsavedEdits(() => !!email.value.trim())
const role = ref<MemberRole>('collaborator')
const inviteCanValidate = ref(false)
// Escolha feita na caixa vale até trocar o papel; sem ela, o padrão acompanha o papel e a permissão (que chega com a lista).
let validateTouched = false
watch(role, (value) => { validateTouched = false; inviteCanValidate.value = canGrantValidate.value && defaultCanValidate(value) })
const lastLink = ref('')
trackOpenLink(() => !!lastLink.value && NEW_LINK_HINT)
const lastExpiry = ref('')
const lastInvitationId = ref('')
const invitationsFailed = ref(false)
// O link só existe no navegador de quem acabou de gerar (o banco guarda apenas o hash).
const knownLinks = ref<Record<string, string>>({})
const copiedId = ref('')
const error = ref('')
const inviting = ref(false)
const copyMessage = ref('')
const errorEl = ref<HTMLElement | null>(null)
const linkInput = ref<HTMLInputElement | null>(null)
const noticeEl = ref<HTMLElement | null>(null)
const listHeadEl = ref<HTMLElement | null>(null)
const peopleHeadEl = ref<HTMLElement | null>(null)
const emailEl = ref<HTMLInputElement | null>(null)
// Falha ao gerar o convite: o erro fica ligado ao campo de e-mail (aria-describedby).
const inviteFailed = ref(false)
const EMAIL_ERROR = /endereço de e-mail|e-mail inválido/i
// Só mexe no foco se ele ainda está onde a pessoa deixou (corpo da página ou o controle que disparou a ação).
const focusFree = (opener: Element | null) => {
  const now = document.activeElement
  return !now || now === document.body || now === opener
}
async function fail(message: string) {
  error.value = message
  await nextTick()
  errorEl.value?.focus()
}
const session = useSessionStore()
const me = ref<MyPermissions | null>(null)
// Só controla a interface; quem decide é o banco (RLS + guard_member_change).
const canManage = computed(() => me.value?.canManageUsers === true)
const isAdmin = computed(() => me.value?.role === 'admin')
// Conceder "pode validar": só administrador ou quem já valida (o banco recusa o resto; aqui a opção nem aparece).
const canGrantValidate = computed(() => isAdmin.value || members.value.find((m) => m.id === me.value?.memberId)?.can_validate === true)
watch(canGrantValidate, (ok) => { if (!validateTouched) inviteCanValidate.value = ok && defaultCanValidate(role.value) })

async function load() {
  const uid = session.user?.id
  me.value = uid ? await myPermissions(props.orgId, uid) : null
  members.value = await listMembers(props.orgId)
  if (!canManage.value) {
    invitations.value = []
    invitationsFailed.value = false
  } else {
    try {
      invitations.value = await listInvitations(props.orgId)
      invitationsFailed.value = false
    } catch {
      // Mantém a lista que já estava na tela: zero convites aqui seria mentira.
      invitationsFailed.value = true
    }
  }
  // O convite que acabou de ser gerado foi cancelado ou usado (aqui ou em outro lugar): o link não serve mais.
  const last = invitations.value.find((i) => i.id === lastInvitationId.value)
  if (last && (last.revoked_at || last.used_at)) {
    lastLink.value = ''
    lastExpiry.value = ''
    lastInvitationId.value = ''
  }
}
const reloadInvitations = () => load().catch((e) => (error.value = errorMessage(e)))
onMounted(() => load().catch((e) => (error.value = errorMessage(e))))

async function invite() {
  if (inviting.value) return
  error.value = ''
  inviteFailed.value = false
  const back = rememberFocus()
  const opener = document.activeElement
  let created = false
  inviting.value = true
  try {
    const inv = await createInvitation(props.orgId, email.value, role.value, canOfferValidate(role.value) && canGrantValidate.value && inviteCanValidate.value)
    lastLink.value = inv.link
    lastExpiry.value = formatDateTime(inv.expires_at)
    lastInvitationId.value = inv.invitation_id
    knownLinks.value[inv.invitation_id] = inv.link
    email.value = ''
    created = true
    await load()
  } catch (e) {
    const message = errorMessage(e)
    // Só erro do próprio e-mail liga ao campo; rede, limite e permissão ficam só no alerta.
    inviteFailed.value = !created && EMAIL_ERROR.test(message)
    await fail(message)
  } finally {
    inviting.value = false
    await back()
    // O resultado é o que a pessoa precisa ver e copiar: leva o foco para o aviso "Link criado".
    if (created && lastLink.value && focusFree(opener)) {
      await nextTick()
      noticeEl.value?.focus()
    }
  }
}

async function revoke(id: string) {
  const target = invitations.value.find((i) => i.id === id)?.email
  const opener = document.activeElement
  error.value = ''
  try {
    await revokeInvitation(id)
    // O cancelamento já gravou: a linha sai de "Válido até" mesmo que a recarga falhe.
    invitations.value = invitations.value.map((i) => (i.id === id ? { ...i, revoked_at: new Date().toISOString() } : i))
    // O cancelamento já gravou: o link recém-gerado não vale mais, mesmo que a lista falhe ao recarregar.
    delete knownLinks.value[id]
    if (id === lastInvitationId.value) {
      lastLink.value = ''
      lastExpiry.value = ''
      lastInvitationId.value = ''
    }
    copyMessage.value = target ? `Convite de ${target} cancelado.` : 'Convite cancelado.'
    await load()
    // O botão que foi tocado saiu da tela: o foco vai para a lista (ou para o campo de e-mail, se ela sumiu).
    await nextTick()
    if (focusFree(opener)) (listHeadEl.value ?? emailEl.value)?.focus()
  } catch (e) {
    await fail(errorMessage(e))
  }
}

async function toggleValidate(id: string, event: Event) {
  const box = event.target as HTMLInputElement
  const value = box.checked
  error.value = ''
  // Resposta perdida: o banco pode ter gravado; a recarga logo abaixo é que mostra o valor real.
  let lost = false
  try {
    await setCanValidate(id, value)
  } catch (e) {
    box.checked = !value
    lost = isLostResponse(e)
    if (!lost) await fail(errorMessage(e))
  }
  try {
    await load()
    if (lost) await fail('A resposta não chegou. A lista mostra o que está gravado.')
  } catch {
    if (!error.value) await fail('A mudança pode ter sido gravada, mas a lista não foi atualizada. Recarregue a página para conferir.')
  }
}

// Suspender, reativar e retirar. A tela só oferece o que o banco aceita (guard_member_change e a política de atualização);
// o banco decide de qualquer forma. Cliente fica de fora: o acesso dele se trata em "Clientes".
type Action = 'suspend' | 'reactivate' | 'remove'
type Row = (typeof members.value)[number]
function actionsFor(m: Row): Action[] {
  if (!canManage.value || m.id === me.value?.memberId || m.role === 'client' || m.status === 'revoked') return []
  if (m.role === 'admin' && !isAdmin.value) return []
  // Tirar alguém de "suspenso" é só de administrador.
  if (m.status === 'suspended') return isAdmin.value ? ['reactivate', 'remove'] : []
  return ['suspend', 'remove']
}
const ACTION_LABELS: Record<Action, string> = { suspend: 'Suspender', reactivate: 'Reativar', remove: 'Retirar' }
const personName = (m: Row) => m.profiles?.full_name || 'Esta pessoa'
const confirming = ref<{ member: Row; action: Action } | null>(null)
const statusBusy = ref(false)

function effectText(m: Row, action: Action) {
  const name = personName(m)
  const lost = `${name} perde o acesso à empresa agora, e o que ainda estiver na fila do aparelho dela será recusado pelo servidor.`
  const invites = 'Convites que ela criou e ninguém usou deixam de valer.'
  if (action === 'suspend') return `${lost} Os vínculos com obras ficam guardados e só um administrador reativa. ${invites}`
  return `${lost} Para voltar, precisa de um novo convite e começa sem obras. ${invites}`
}

async function changeStatus(m: Row, action: Action) {
  const status = action === 'suspend' ? 'suspended' : action === 'reactivate' ? 'active' : 'revoked'
  statusBusy.value = true
  error.value = ''
  copyMessage.value = ''
  let written = false
  try {
    await setMemberStatus(m.id, status)
    written = true
  } catch (e) {
    await fail(errorMessage(e))
  }
  try {
    await load()
  } catch {
    if (written) copyMessage.value = 'A mudança foi gravada, mas a lista não foi atualizada; recarregue a página antes de repetir.'
  }
  if (written && !copyMessage.value) {
    const name = personName(m)
    copyMessage.value = action === 'suspend' ? `Acesso de ${name} suspenso.` : action === 'reactivate' ? `Acesso de ${name} reativado.`
      : `Acesso de ${name} removido da empresa.`
  }
  statusBusy.value = false
  if (written) {
    await nextTick()
    peopleHeadEl.value?.focus()
  }
}

function ask(m: Row, action: Action) {
  if (action === 'reactivate') void changeStatus(m, action)
  else confirming.value = { member: m, action }
}
async function confirmStatus() {
  const current = confirming.value
  if (!current || statusBusy.value) return
  confirming.value = null
  await changeStatus(current.member, current.action)
}

function inviteStatus(i: (typeof invitations.value)[number]): string {
  return inviteExpiryLabel(i, new Date(), formatDateTime)
}

const COPY_OK = 'Link copiado. Ele dá acesso: envie só à pessoa convidada.'
const COPY_FAIL = 'Não foi possível copiar. Selecione o link e copie manualmente.'

async function copyKnown(id: string) {
  const input = document.getElementById(`link-${id}`) as HTMLInputElement | null
  try {
    await navigator.clipboard.writeText(knownLinks.value[id] ?? '')
    copiedId.value = id
    copyMessage.value = COPY_OK
    setTimeout(() => (copiedId.value = ''), 2500)
  } catch {
    copiedId.value = ''
    copyMessage.value = COPY_FAIL
    input?.select()
  }
}

function selectAll(event: Event) {
  (event.target as HTMLInputElement).select()
}

const STATUS_LABELS: Record<string, string> = { suspended: 'Suspenso', revoked: 'Removido' }
const activeCount = computed(() => members.value.filter((m) => m.status === 'active').length)
const openInvites = computed(() => invitations.value.filter((i) => !i.used_at && !i.revoked_at && new Date(i.expires_at) > new Date()).length)
const stampCells = computed(() => [
  { label: 'Pessoas ativas', value: activeCount.value },
  ...(canManage.value && !invitationsFailed.value ? [{ label: 'Convites em aberto', value: openInvites.value }] : []),
])
const orgName = ref('')
onMounted(() => getOrganization(props.orgId).then((o) => (orgName.value = o?.name ?? '')).catch(() => undefined))
const copied = ref(false)
async function copyLink() {
  try {
    await navigator.clipboard.writeText(lastLink.value)
    copied.value = true
    copyMessage.value = COPY_OK
    setTimeout(() => (copied.value = false), 2500)
  } catch {
    copied.value = false
    copyMessage.value = COPY_FAIL
    linkInput.value?.select()
  }
}
</script>

<template>
  <nav
    class="crumbs"
    aria-label="Caminho"
  >
    <RouterLink :to="`/org/${orgId}`">
      {{ orgName || 'Empresa' }}
    </RouterLink>
    <span aria-hidden="true">/</span>
    <span aria-current="page">Equipe e clientes</span>
  </nav>
  <main class="page page-after-crumbs">
    <PageStamp
      title="Equipe e clientes"
      subtitle="Quem acessa a empresa e o que cada pessoa pode fazer."
      :cells="stampCells"
    />
    <p
      id="members-error"
      ref="errorEl"
      role="alert"
      class="error"
      tabindex="-1"
    >
      {{ error }}
    </p>
    <p role="status">
      {{ copyMessage }}
    </p>

    <section aria-labelledby="h-membros">
      <h2
        id="h-membros"
        ref="peopleHeadEl"
        tabindex="-1"
      >
        Pessoas
      </h2>
      <ul class="list">
        <li
          v-for="m in members"
          :key="m.id"
        >
          <div class="row-main">
            <strong>{{ m.profiles?.full_name || 'Nome não informado' }}<span v-if="m.id === me?.memberId"> (você)</span></strong>
            <span class="row-meta">{{ ROLE_LABELS[m.role] }}</span>
          </div>
          <div class="row-aside">
            <span
              v-if="m.status !== 'active'"
              class="tag tag-alerta"
            >{{ STATUS_LABELS[m.status] ?? m.status }}</span>
            <label
              v-if="canManage && m.id !== me?.memberId && (m.role === 'engineer' || (m.role === 'admin' && isAdmin))"
              class="check"
            >
              <input
                type="checkbox"
                :checked="m.can_validate"
                :disabled="!m.can_validate && !canGrantValidate"
                :aria-label="`Pode validar serviços: ${m.profiles?.full_name || 'pessoa sem nome'}`"
                @change="toggleValidate(m.id, $event)"
              >
              Pode validar serviços
            </label>
            <span
              v-else-if="m.can_validate"
              class="tag tag-ok"
            >Valida serviços</span>
            <button
              v-for="action in actionsFor(m)"
              :key="action"
              type="button"
              class="button-secondary"
              :disabled="statusBusy"
              :aria-label="`${ACTION_LABELS[action]}: ${personName(m)}`"
              :data-member-action="`${action}-${m.id}`"
              @click="ask(m, action)"
            >
              {{ ACTION_LABELS[action] }}
            </button>
          </div>
          <p
            v-if="validationWarning(m.profiles, m.can_validate)"
            class="warning row-note"
          >
            {{ validationWarning(m.profiles, m.can_validate) }}
            <RouterLink
              v-if="m.id === me?.memberId"
              to="/perfil"
            >
              Completar meu perfil
            </RouterLink>
            <template v-else>
              Peça para a pessoa completar o perfil em Meu perfil.
            </template>
          </p>
        </li>
      </ul>
    </section>

    <section
      v-if="canManage"
      aria-labelledby="h-convidar"
    >
      <h2 id="h-convidar">
        Convidar pessoa
      </h2>
      <form
        :inert="inviting || undefined"
        @submit.prevent="invite"
      >
        <label for="inv-email">E-mail</label>
        <input
          id="inv-email"
          ref="emailEl"
          v-model="email"
          :aria-invalid="inviteFailed || undefined"
          :aria-describedby="inviteFailed ? 'members-error' : undefined"
          type="email"
          inputmode="email"
          autocomplete="off"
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
          <option
            v-if="isAdmin"
            value="admin"
          >
            {{ ROLE_LABELS.admin }}
          </option>
        </select>
        <label
          v-if="role === 'engineer' && canGrantValidate"
          class="check"
          for="inv-validate"
        >
          <input
            id="inv-validate"
            v-model="inviteCanValidate"
            type="checkbox"
            @change="validateTouched = true"
          >
          Pode validar serviços
        </label>
        <button
          type="submit"
          :disabled="inviting"
          :aria-busy="inviting"
        >
          {{ inviting ? 'Gerando…' : 'Gerar link de convite' }}
        </button>
      </form>
      <div
        class="notice-region"
        role="status"
      >
        <div
          v-if="lastLink"
          class="notice"
        >
          <p
            ref="noticeEl"
            tabindex="-1"
          >
            <strong>Link criado.</strong> Ele aparece só agora, vale 72 horas (até {{ lastExpiry }}) e funciona uma única vez. Envie por WhatsApp ou e-mail.
          </p>
          <div class="copy-field">
            <input
              ref="linkInput"
              :value="lastLink"
              readonly
              aria-label="Link do convite"
              @focus="selectAll"
            >
            <button
              type="button"
              class="button-secondary"
              @click="copyLink"
            >
              {{ copied ? 'Copiado' : 'Copiar link' }}
            </button>
          </div>
        </div>
      </div>

      <div role="alert">
        <p
          v-if="invitationsFailed"
          class="error"
        >
          Não foi possível carregar os convites gerados.
          <button
            type="button"
            class="link"
            @click="reloadInvitations"
          >
            Tentar de novo
          </button>
        </p>
      </div>
      <h2
        v-if="invitations.length"
        ref="listHeadEl"
        tabindex="-1"
      >
        Convites gerados
      </h2>
      <ul
        v-if="invitations.length"
        class="list"
      >
        <li
          v-for="i in invitations"
          :key="i.id"
        >
          <div class="row-main">
            <strong>{{ i.email }}</strong>
            <span class="row-meta">{{ ROLE_LABELS[i.role] }}. {{ inviteStatus(i) }}</span>
          </div>
          <input
            v-if="knownLinks[i.id] && !i.used_at && !i.revoked_at"
            :id="`link-${i.id}`"
            :value="knownLinks[i.id]"
            readonly
            :aria-label="`Endereço para copiar, convite de ${i.email}`"
            @focus="selectAll"
          >
          <button
            v-if="knownLinks[i.id] && !i.used_at && !i.revoked_at"
            type="button"
            class="button-secondary"
            :aria-label="`Copiar link de ${i.email}`"
            @click="copyKnown(i.id)"
          >
            {{ copiedId === i.id ? 'Copiado' : 'Copiar link' }}
          </button>
          <button
            v-if="!i.used_at && !i.revoked_at"
            type="button"
            class="button-secondary"
            :aria-label="`Cancelar convite de ${i.email}, ${ROLE_LABELS[i.role]}`"
            @click="revoke(i.id)"
          >
            Cancelar convite
          </button>
        </li>
      </ul>
    </section>
    <ConfirmDialog
      return-focus="#h-membros"
      :open="!!confirming"
      :title="confirming ? `${confirming.action === 'suspend' ? 'Suspender' : 'Retirar'} ${personName(confirming.member)}?` : ''"
      :confirm-label="confirming?.action === 'suspend' ? 'Suspender' : 'Retirar da empresa'"
      cancel-label="Cancelar"
      @confirm="confirmStatus"
      @cancel="confirming = null"
    >
      <p v-if="confirming">
        {{ effectText(confirming.member, confirming.action) }}
      </p>
    </ConfirmDialog>
  </main>
</template>
