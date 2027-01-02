<script setup lang="ts">
import { formatDateTime } from '@/shared/lib/format'
import { computed, nextTick, reactive, ref, shallowRef, watch } from 'vue'
import { supabase } from '@/services/supabase'
import { errorMessage } from '@/shared/lib/errors'
import { savedButNotReloaded } from '@/shared/lib/reload'
import { LEAVE_MESSAGE, trackUnsavedForm } from '@/shared/lib/unsavedEdits'
import { uuidv7 } from '@/shared/lib/uuid'
import type { Tables } from '@/shared/types/database'
import { workspaceAccess } from '@/features/projects/access'
import ConfirmDialog from '@/shared/ui/ConfirmDialog.vue'
import PageStamp from '@/shared/ui/PageStamp.vue'

const props = defineProps<{ orgId: string }>()
const pageSize = 20
const rows = shallowRef<Tables<'clients'>[]>([])
const contacts = shallowRef<Pick<Tables<'clients'>, 'id' | 'name' | 'email' | 'phone'>[]>([])
const search = ref('')
const query = ref('')
const archived = ref(false)
const page = ref(0)
const count = ref(0)
const canEdit = ref(false)
const canInvite = ref(false)
const loading = ref(false)
const loadFailed = ref(false)
// A lista só aparece quando há o que listar (o aviso de carregando e o de vazio ficam na região viva acima dela).
const showList = computed(() => !loading.value && (rows.value.length > 0 || contacts.value.length > 0 || loadFailed.value))
const saving = ref(false)
const invitingId = ref('')
// Revogar tira o acesso na hora: pede confirmação antes.
const revoking = ref<{ id: string; name: string } | null>(null)
const error = ref('')
const link = ref('')
const linkExpires = ref('')
const copied = ref(false)
const copyMessage = ref('')
const linkInput = ref<HTMLInputElement | null>(null)
const errorEl = ref<HTMLElement | null>(null)
const listHeadEl = ref<HTMLElement | null>(null)
async function copyLink() {
  try {
    await navigator.clipboard.writeText(link.value)
    copied.value = true
    copyMessage.value = 'Link copiado. Ele dá acesso: envie só à pessoa convidada.'
    setTimeout(() => (copied.value = false), 2500)
  } catch {
    copied.value = false
    copyMessage.value = 'Não foi possível copiar. Selecione o link e copie manualmente.'
    linkInput.value?.select()
  }
}
function hideLink() {
  link.value = ''
  linkExpires.value = ''
  copyMessage.value = ''
}
const notice = ref('')
const editing = ref<string | null>(null)
let newClientId: string | null = null
const showForm = ref(false)
const form = reactive({ name: '', person_type: 'PF' as 'PF' | 'PJ', email: '', phone: '', notes: '', registration: '' })
const markSaved = trackUnsavedForm(() => form, () => showForm.value)
const current = computed(() => rows.value.find((row) => row.id === editing.value))
let loadRequest = 0

async function load() {
  const request = ++loadRequest
  loading.value = true
  if (loadFailed.value) error.value = ''
  loadFailed.value = false
  try {
    const access = await workspaceAccess(props.orgId)
    const first = page.value * pageSize
    const last = first + pageSize - 1
    const pattern = `%${query.value}%`
    if (access.edit) {
      let list = supabase.from('clients').select('*', { count: 'exact' }).eq('organization_id', props.orgId)
      list = archived.value ? list.not('archived_at', 'is', null) : list.is('archived_at', null)
      const result = await list.ilike('name', pattern).order('name').order('id').range(first, last)
      if (request !== loadRequest) return
      if (result.error) throw result.error
      rows.value = result.data
      contacts.value = []
      count.value = result.count ?? 0
    } else {
      const result = await supabase.rpc('list_c01_client_contacts', { p_org: props.orgId, p_archived: archived.value }, { count: 'exact' })
        .ilike('name', pattern).order('name').order('id').range(first, last)
      if (request !== loadRequest) return
      if (result.error) throw result.error
      rows.value = []
      contacts.value = result.data
      count.value = result.count ?? 0
    }
    if (request !== loadRequest) return
    // Página que esvaziou (outro usuário ou esta pessoa mexeu nos clientes): volta uma, até a primeira. O watch recarrega.
    if (page.value > 0 && !rows.value.length && !contacts.value.length) { page.value -= 1; return }
    canEdit.value = access.edit
    canInvite.value = access.manageUsers
  } catch (err) {
    if (request === loadRequest) { error.value = errorMessage(err); loadFailed.value = true }
  } finally {
    if (request === loadRequest) loading.value = false
  }
}

function open(row?: Tables<'clients'>) {
  if (showForm.value && (row?.id ?? null) === editing.value) return
  if (markSaved.dirty() && !window.confirm(LEAVE_MESSAGE)) return
  editing.value = row?.id ?? null
  newClientId = null
  showForm.value = true
  link.value = ''
  error.value = ''
  Object.assign(form, {
    name: row?.name ?? '', person_type: row?.person_type ?? 'PF', email: row?.email ?? '',
    phone: row?.phone ?? '', notes: row?.notes ?? '', registration: '',
  })
  markSaved()
}

async function action(run: () => Promise<void>) {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try { await run() } catch (err) {
    error.value = errorMessage(err)
    await nextTick()
    errorEl.value?.focus()
  } finally {
    saving.value = false
    invitingId.value = ''
    // Arquivar ou reativar recarrega a lista e a linha pode sumir com o botão que tinha o foco: se o foco caiu no body,
    // vai para um alvo que não sai da tela (o erro, quando há, já o recebeu). O título da lista, não a busca: campo de
    // texto focado abre o teclado no celular.
    await nextTick()
    if (!document.activeElement || document.activeElement === document.body) listHeadEl.value?.focus()
  }
}

function save() {
  return action(async () => {
    const registration = form.registration.trim()
    const fields = {
      name: form.name.trim(), person_type: form.person_type, email: form.email.trim() || undefined,
      phone: form.phone.trim() || undefined, notes: form.notes.trim() || undefined,
    }
    const params = {
      p_org: props.orgId, p_name: fields.name, p_type: fields.person_type,
      p_email: fields.email, p_phone: fields.phone, p_notes: fields.notes, p_document: registration || undefined,
    }
    const { error } = editing.value
      ? await supabase.rpc('save_client', { ...params, p_client: editing.value })
      : await supabase.rpc('save_client', { ...params, p_new_client: (newClientId ??= uuidv7()) })
    if (!editing.value && newClientId && error?.code === '23505') {
      // A primeira tentativa gravou, mas a resposta se perdeu e os dados mudaram: o próximo envio troca o cadastro gravado.
      await load()
      editing.value = newClientId
      newClientId = null
      throw new Error('Este cliente já tinha sido gravado antes, com outros dados. Para trocar pelos que estão na tela, salve de novo.')
    }
    if (error) throw error
    showForm.value = false
    await reloadAfter('Cliente gravado.')
  })
}

// A gravação já aconteceu: se só a releitura falhar, a faixa de erro diz que gravou (load() mostra o erro dela sozinho).
async function reloadAfter(done: string) {
  await load()
  if (loadFailed.value) error.value = savedButNotReloaded(done)
}

function changeDocument(row: Tables<'clients'>) {
  return action(async () => {
    const { error } = await supabase.rpc('set_client_document', { p_org: props.orgId, p_client: row.id, p_document: '' })
    if (error) throw error
    await reloadAfter('Documento removido.')
  })
}

function archive(row: Tables<'clients'>) {
  if (editing.value === row.id && markSaved.dirty() && !window.confirm(LEAVE_MESSAGE)) return
  return action(async () => {
    const { error } = await supabase.from('clients').update({ archived_at: row.archived_at ? null : new Date().toISOString() })
      .eq('organization_id', props.orgId).eq('id', row.id).select('id').single()
    if (error) throw error
    // Só fecha o formulário do próprio cliente: o de outro pode ter texto digitado.
    if (editing.value === row.id) showForm.value = false
    if (rows.value.length === 1 && page.value > 0) page.value -= 1
    else await reloadAfter('Alteração gravada.')
  })
}

function invite(row: Tables<'clients'>) {
  return action(async () => {
    invitingId.value = row.id
    hideLink()
    notice.value = ''
    const { data, error } = await supabase.rpc('create_client_invitation', { p_org: props.orgId, p_client: row.id })
    if (error) throw error
    const token = data[0]?.token
    linkExpires.value = data[0]?.expires_at ?? ''
    if (token) link.value = new URL(`/convite/${token}`, window.location.origin).href
    else {
      notice.value = 'Conta existente vinculada ao cliente.'
      await reloadAfter('Conta vinculada.')
    }
  })
}

function revoke(row: { id: string }) {
  return action(async () => {
    const { error } = await supabase.rpc('revoke_client_access', { p_org: props.orgId, p_client: row.id })
    if (error) throw error
    link.value = ''
    await reloadAfter('Acesso revogado.')
  })
}

watch(() => props.orgId, () => { rows.value = []; contacts.value = []; showForm.value = false; link.value = ''; page.value = 0 })
watch([() => props.orgId, page, query, archived], load, { immediate: true })
</script>

<template>
  <nav
    class="crumbs"
    aria-label="Localização"
  >
    <RouterLink :to="`/org/${orgId}`">Painel</RouterLink>
  </nav>
  <main class="page page-after-crumbs">
    <PageStamp title="Clientes" />
    <p
      ref="errorEl"
      class="error"
      role="alert"
      tabindex="-1"
    >
      {{ error }}
    </p>
    <p role="status">
      {{ notice }}
    </p>
    <form @submit.prevent="page = 0; query = search.trim()">
      <label>Buscar por nome <input
        v-model="search"
        type="search"
      ></label>
      <button>Buscar</button>
      <label class="check"><input
        v-model="archived"
        type="checkbox"
        @change="page = 0"
      > Mostrar arquivados</label>
    </form>
    <button
      v-if="canEdit"
      type="button"
      :disabled="saving"
      @click="open()"
    >
      Novo cliente
    </button>
    <section v-if="showForm && canEdit">
      <h2>{{ editing ? 'Editar cliente' : 'Novo cliente' }}</h2>
      <form
        :inert="saving || undefined"
        @submit.prevent="save"
      >
        <label>Nome ou razão social <input
          v-model="form.name"
          required
          maxlength="200"
        ></label>
        <label>Tipo de pessoa
          <select v-model="form.person_type"><option value="PF">Pessoa física</option><option value="PJ">Pessoa jurídica</option></select>
        </label>
        <label>{{ form.person_type === 'PF' ? 'CPF' : 'CNPJ' }} (opcional)
          <input
            v-model="form.registration"
            :placeholder="current?.document_number_masked ?? ''"
            :inputmode="form.person_type === 'PF' ? 'numeric' : 'text'"
            autocomplete="off"
          >
        </label>
        <button
          v-if="current?.document_number_masked"
          type="button"
          :disabled="saving"
          @click="changeDocument(current)"
        >
          {{ form.person_type === 'PF' ? 'Apagar CPF' : 'Apagar CNPJ' }}
        </button>
        <label>E-mail (opcional) <input
          v-model="form.email"
          type="email"
          maxlength="254"
        ></label>
        <label>Telefone (opcional) <input
          v-model="form.phone"
          type="tel"
          maxlength="40"
        ></label>
        <label>Observações (opcional) <textarea
          v-model="form.notes"
          maxlength="2000"
        /></label>
        <div class="actions">
          <button :disabled="saving">
            Salvar cliente
          </button>
          <button
            type="button"
            :disabled="saving"
            @click="showForm = false"
          >
            Cancelar
          </button>
        </div>
      </form>
    </section>
    <p role="status">
      {{ copyMessage }}
    </p>
    <div
      role="status"
      aria-label="Link do convite gerado"
    >
      <template v-if="link">
        <label>Link do convite <input
          ref="linkInput"
          :value="link"
          readonly
          @focus="($event.target as HTMLInputElement).select()"
        ></label>
        <p class="hint">
          {{ linkExpires ? `Funciona uma única vez e vale até ${formatDateTime(linkExpires)}.` : 'Funciona uma única vez.' }}
          Envie só para o cliente.
        </p>
        <div class="actions">
          <button
            type="button"
            class="button-secondary"
            @click="copyLink"
          >
            {{ copied ? 'Copiado' : 'Copiar link' }}
          </button>
          <button
            type="button"
            class="button-secondary"
            @click="hideLink"
          >
            Ocultar link
          </button>
        </div>
      </template>
    </div>
    <h2
      id="clients-list-heading"
      ref="listHeadEl"
      tabindex="-1"
    >
      {{ archived ? 'Clientes arquivados' : 'Lista de clientes' }}
    </h2>
    <div role="status">
      <p v-if="loading">
        Carregando clientes…
      </p>
      <p v-else-if="!rows.length && !contacts.length && !loadFailed">
        Nenhum cliente encontrado.
      </p>
    </div>
    <ul
      v-if="showList && !canEdit"
      class="list list-spaced"
    >
      <li
        v-for="contact in contacts"
        :key="contact.id"
      >
        <div class="row-main">
          <strong>{{ contact.name }}</strong>
          <a
            v-if="contact.phone"
            class="row-meta contact-link"
            :href="`tel:${contact.phone}`"
          >{{ contact.phone }}</a>
          <a
            v-if="contact.email"
            class="row-meta contact-link"
            :href="`mailto:${contact.email}`"
          >{{ contact.email }}</a>
        </div>
      </li>
    </ul>
    <ul
      v-else-if="showList"
      class="list list-spaced"
    >
      <li
        v-for="row in rows"
        :key="row.id"
      >
        <div class="row-main">
          <strong>{{ row.name }}</strong>
          <span
            v-if="row.document_number_masked"
            class="row-meta"
          >{{ row.document_number_masked }}</span>
          <span
            v-if="row.archived_at"
            class="tag"
          >Arquivado</span>
        </div>
        <div
          v-if="canEdit"
          class="row-aside"
        >
          <button
            class="button-secondary"
            type="button"
            :disabled="saving"
            @click="open(row)"
          >
            Editar
          </button>
          <button
            class="button-secondary"
            type="button"
            :disabled="saving"
            @click="archive(row)"
          >
            {{ row.archived_at ? 'Reativar' : 'Arquivar' }}
          </button>
          <button
            v-if="canInvite && row.email && !row.profile_id && !row.archived_at"
            class="button-secondary"
            type="button"
            :disabled="saving"
            @click="invite(row)"
          >
            {{ invitingId === row.id ? 'Enviando…' : 'Conceder acesso ao portal' }}
          </button>
          <button
            v-if="canInvite"
            class="button-secondary"
            type="button"
            :disabled="saving"
            @click="revoking = { id: row.id, name: row.name }"
          >
            Revogar acesso e convites
          </button>
        </div>
        <p
          v-if="canEdit && canInvite && !row.email && !row.profile_id && !row.archived_at"
          class="hint row-note"
        >
          Para conceder acesso ao portal, informe o e-mail do cliente em "Editar".
        </p>
      </li>
    </ul>
    <ConfirmDialog
      return-focus="#clients-list-heading"
      :open="!!revoking"
      :title="`Revogar o acesso de ${revoking?.name ?? ''}?`"
      confirm-label="Revogar acesso"
      cancel-label="Cancelar"
      @confirm="revoke(revoking!); revoking = null"
      @cancel="revoking = null"
    >
      <p>
        O cliente perde o acesso ao portal agora e os convites dele que ainda não foram usados são cancelados. O cadastro e as
        obras vinculadas continuam; para dar acesso de novo, use "Conceder acesso ao portal".
      </p>
    </ConfirmDialog>
    <nav
      v-if="page || count > pageSize"
      class="actions"
      aria-label="Páginas de clientes"
    >
      <button
        class="button-secondary"
        :disabled="page === 0 || loading"
        @click="page--"
      >
        Anterior
      </button>
      <span> Página {{ page + 1 }} </span>
      <button
        class="button-secondary"
        :disabled="(page + 1) * pageSize >= count || loading"
        @click="page++"
      >
        Próxima
      </button>
    </nav>
  </main>
</template>

<style scoped>
/* Telefone e e-mail do cliente: alvo de toque de 44 px, um embaixo do outro. */
.contact-link {
  display: flex;
  align-items: center;
  min-height: 2.75rem;
  min-width: 2.75rem;
}
</style>
