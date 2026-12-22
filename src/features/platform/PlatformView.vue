<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  archiveAnnouncement, createAnnouncement, isActive, listAnnouncements, platformOrganizations, platformOverview,
  publishLegalDocument, setSuspension, type Announcement, type LegalKind, type PlatformOrganization, type PlatformOverview,
} from './api'
import { latestLegalDocuments, type LegalDocument } from '@/features/organizations/api'
import { errorMessage } from '@/shared/lib/errors'
import { rememberFocus } from '@/shared/lib/focus'
import { trackUnsavedEdits } from '@/shared/lib/unsavedEdits'
import { formatDate, formatDateTime } from '@/shared/lib/format'
import PageStamp from '@/shared/ui/PageStamp.vue'
import MfaGate from './MfaGate.vue'

const LEGAL_LABELS: Record<LegalKind, string> = { terms: 'Termos de uso', privacy: 'Política de privacidade', dpa: 'Acordo de tratamento de dados (DPA)' }
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

const overview = ref<PlatformOverview | null>(null)
const orgs = ref<PlatformOrganization[]>([])
const announcements = ref<Announcement[]>([])
const legal = ref<LegalDocument[]>([])
const error = ref('')
const notice = ref('')
// O banco só responde a sessão com segundo fator; a tela nem pede os dados antes disso.
const verified = ref(false)
const busy = ref(false)
const noticeEl = ref<HTMLElement | null>(null)
// Um envio por vez: o formulário fica inerte até a resposta; o que se digitasse nesse tempo seria limpo junto.
async function send(run: () => Promise<void>) {
  if (busy.value) return
  const back = rememberFocus(() => noticeEl.value)
  busy.value = true
  try { await run() } finally { busy.value = false; await back() }
}

async function load() {
  error.value = ''
  try {
    ;[overview.value, orgs.value, announcements.value, legal.value] = await Promise.all([
      platformOverview(), platformOrganizations(), listAnnouncements(), latestLegalDocuments(['terms', 'privacy', 'dpa']),
    ])
  } catch (e) {
    error.value = errorMessage(e)
  }
}
function open() {
  verified.value = true
  return load()
}

const cells = computed(() => {
  const o = overview.value
  if (!o) return []
  return [
    { label: 'Empresas', value: o.organizations_suspended ? `${o.organizations} (${o.organizations_suspended} suspensas)` : o.organizations },
    { label: 'Usuários confirmados', value: `${o.users_confirmed} de ${o.users}` },
    { label: 'Entraram em 7 dias', value: o.active_7d },
    { label: 'Entraram em 30 dias', value: o.active_30d },
  ]
})

const byMonth = computed(() =>
  (overview.value?.organizations_by_month ?? []).map((m) => {
    const [y, mm] = m.month.split('-')
    return { label: `${MONTHS[Number(mm) - 1]}/${y?.slice(2)}`, count: m.count }
  }),
)

function people(o: PlatformOrganization): string {
  const parts = [
    [o.admins, 'admin'], [o.engineers, 'eng.'], [o.collaborators, 'colab.'], [o.clients, 'cliente'],
  ].filter(([n]) => Number(n) > 0).map(([n, l]) => `${n} ${l}`)
  return parts.length ? parts.join(', ') : 'Ninguém ativo'
}

// ---------------------------------------------------------------- suspensão
const suspending = ref<string | null>(null)
const reason = ref('')
const confirmSuspend = (o: PlatformOrganization) => send(() => suspend(o))
async function suspend(o: PlatformOrganization) {
  try {
    await setSuspension(o.id, true, reason.value)
    notice.value = `${o.name} suspensa. Os membros perderam o acesso.`
    suspending.value = null
    reason.value = ''
    await load()
  } catch (e) {
    error.value = errorMessage(e)
  }
}
async function reactivate(o: PlatformOrganization) {
  if (!window.confirm(`Reativar ${o.name}? Os membros voltam a ter acesso.`)) return
  try {
    await setSuspension(o.id, false)
    notice.value = `${o.name} reativada.`
    await load()
  } catch (e) {
    error.value = errorMessage(e)
  }
}

// ---------------------------------------------------------------- avisos
const ann = ref({ title: '', body: '', level: 'info' as 'info' | 'warning', endsAt: '' })
const publishAnnouncement = () => send(announce)
async function announce() {
  try {
    await createAnnouncement(ann.value)
    notice.value = 'Aviso publicado para todos os usuários.'
    ann.value = { title: '', body: '', level: 'info', endsAt: '' }
    await load()
  } catch (e) {
    error.value = errorMessage(e)
  }
}
async function archive(a: Announcement) {
  try {
    await archiveAnnouncement(a.id)
    notice.value = 'Aviso retirado.'
    await load()
  } catch (e) {
    error.value = errorMessage(e)
  }
}
function announcementStatus(a: Announcement): string {
  if (a.archived_at) return `Retirado em ${formatDate(a.archived_at)}`
  if (!isActive(a)) return `Encerrado em ${formatDate(a.ends_at)}`
  return a.ends_at ? `No ar até ${formatDateTime(a.ends_at)}` : 'No ar, sem data para sair'
}

// ---------------------------------------------------------------- documentos legais
const doc = ref({ kind: 'terms' as LegalKind, version: '', content: '', isDraft: false })
trackUnsavedEdits(() => [suspending.value && reason.value, ann.value.title, ann.value.body, doc.value.version, doc.value.content]
  .some((text) => !!text?.trim()))
async function publishDoc() {
  if (!window.confirm(`Publicar ${LEGAL_LABELS[doc.value.kind]} versão ${doc.value.version}? Novos cadastros e convites passam a exigir o aceite desta versão.`)) return
  await send(publishNow)
}
async function publishNow() {
  try {
    await publishLegalDocument(doc.value)
    notice.value = `${LEGAL_LABELS[doc.value.kind]} versão ${doc.value.version} publicada.`
    doc.value = { kind: doc.value.kind, version: '', content: '', isDraft: false }
    await load()
  } catch (e) {
    error.value = errorMessage(e)
  }
}
</script>

<template>
  <MfaGate
    v-if="!verified"
    @verified="open"
  />
  <main
    v-else
    class="page page-wide"
  >
    <PageStamp
      title="Plataforma"
      subtitle="Uso e controle das contas. Mostra só números por empresa: nada de obras, fotos, documentos ou dados das pessoas."
      :cells="cells"
    />
    <p
      v-if="error"
      role="alert"
      class="error"
    >
      {{ error }}
    </p>
    <p
      v-if="notice"
      ref="noticeEl"
      tabindex="-1"
      role="status"
      class="success"
    >
      {{ notice }}
    </p>

    <section aria-labelledby="h-empresas">
      <h2 id="h-empresas">
        Empresas
      </h2>
      <div
        class="table-wrap"
        role="region"
        aria-label="Tabela de empresas, role para o lado"
        tabindex="0"
      >
        <table class="data">
          <thead>
            <tr>
              <th scope="col">
                Empresa
              </th>
              <th scope="col">
                Cadastro
              </th>
              <th scope="col">
                Pessoas ativas
              </th>
              <th scope="col">
                Último acesso
              </th>
              <th scope="col">
                Última atividade
              </th>
              <th scope="col">
                Situação
              </th>
              <th scope="col">
                <span class="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <template
              v-for="o in orgs"
              :key="o.id"
            >
              <tr>
                <th scope="row">
                  {{ o.name }}
                </th>
                <td>{{ formatDate(o.created_at) }}</td>
                <td>
                  {{ people(o) }}
                  <span
                    v-if="o.invitations_open"
                    class="muted"
                  ><br>{{ o.invitations_open }} convite(s) em aberto</span>
                </td>
                <td>{{ o.last_sign_in_at ? formatDate(o.last_sign_in_at) : 'Nunca' }}</td>
                <td>{{ o.last_activity_at ? formatDate(o.last_activity_at) : '—' }}</td>
                <td>
                  <span
                    v-if="o.suspended_at"
                    class="tag tag-alerta"
                    :title="o.suspended_reason ?? ''"
                  >Suspensa</span>
                  <span
                    v-else
                    class="tag tag-ok"
                  >Ativa</span>
                </td>
                <td class="cell-action">
                  <button
                    v-if="o.suspended_at"
                    type="button"
                    class="button-secondary"
                    @click="reactivate(o)"
                  >
                    Reativar
                  </button>
                  <button
                    v-else
                    type="button"
                    class="button-secondary"
                    :aria-expanded="suspending === o.id"
                    @click="suspending = suspending === o.id ? null : o.id"
                  >
                    Suspender
                  </button>
                </td>
              </tr>
              <tr
                v-if="o.suspended_at && o.suspended_reason"
                class="row-detail"
              >
                <td colspan="7">
                  Motivo da suspensão ({{ formatDate(o.suspended_at) }}): {{ o.suspended_reason }}
                </td>
              </tr>
              <tr
                v-if="suspending === o.id"
                class="row-detail"
              >
                <td colspan="7">
                  <form
                    class="inline-form"
                    :inert="busy || undefined"
                    @submit.prevent="confirmSuspend(o)"
                  >
                    <label :for="`motivo-${o.id}`">Motivo da suspensão de {{ o.name }}</label>
                    <input
                      :id="`motivo-${o.id}`"
                      v-model="reason"
                      required
                      maxlength="500"
                    >
                    <span class="hint">Fica registrado na auditoria da empresa. Todos os membros perdem o acesso até a reativação.</span>
                    <div class="actions">
                      <button type="submit">
                        Confirmar suspensão
                      </button>
                      <button
                        type="button"
                        class="link"
                        @click="suspending = null"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                </td>
              </tr>
            </template>
            <tr v-if="!orgs.length">
              <td colspan="7">
                Nenhuma empresa cadastrada ainda.
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h3 class="h-spaced">
        Novas empresas por mês
      </h3>
      <dl class="months">
        <div
          v-for="m in byMonth"
          :key="m.label"
        >
          <dt>{{ m.label }}</dt>
          <dd>{{ m.count }}</dd>
        </div>
      </dl>
    </section>

    <section aria-labelledby="h-avisos">
      <h2 id="h-avisos">
        Avisos para os usuários
      </h2>
      <p class="muted">
        Aparecem no topo do app para todo mundo que estiver logado.
      </p>
      <form
        :inert="busy || undefined"
        @submit.prevent="publishAnnouncement"
      >
        <label for="ann-title">Título</label>
        <input
          id="ann-title"
          v-model="ann.title"
          required
          minlength="3"
          maxlength="120"
        >
        <label for="ann-body">Mensagem</label>
        <textarea
          id="ann-body"
          v-model="ann.body"
          required
          rows="3"
          maxlength="2000"
        />
        <label for="ann-level">Tipo</label>
        <select
          id="ann-level"
          v-model="ann.level"
        >
          <option value="info">
            Informativo
          </option>
          <option value="warning">
            Atenção (manutenção, instabilidade)
          </option>
        </select>
        <label for="ann-ends">Sai do ar em <span class="hint">Opcional. Sem data, fica até você retirar.</span></label>
        <input
          id="ann-ends"
          v-model="ann.endsAt"
          type="datetime-local"
        >
        <button type="submit">
          Publicar aviso
        </button>
      </form>
      <ul
        v-if="announcements.length"
        class="list list-spaced"
      >
        <li
          v-for="a in announcements"
          :key="a.id"
        >
          <div class="row-main">
            <strong>{{ a.title }}</strong>
            <span class="row-meta">{{ a.level === 'warning' ? 'Atenção' : 'Informativo' }}. {{ announcementStatus(a) }}</span>
          </div>
          <button
            v-if="isActive(a)"
            type="button"
            class="button-secondary"
            @click="archive(a)"
          >
            Retirar do ar
          </button>
        </li>
      </ul>
    </section>

    <section aria-labelledby="h-termos">
      <h2 id="h-termos">
        Termos e políticas
      </h2>
      <ul class="list">
        <li
          v-for="d in legal"
          :key="d.id"
        >
          <div class="row-main">
            <strong>{{ LEGAL_LABELS[d.kind] }}</strong>
            <span class="row-meta">Versão em vigor: {{ d.version }}</span>
          </div>
          <span
            v-if="d.is_draft"
            class="tag tag-alerta"
          >Rascunho</span>
        </li>
      </ul>
      <form
        :inert="busy || undefined"
        @submit.prevent="publishDoc"
      >
        <label for="doc-kind">Documento</label>
        <select
          id="doc-kind"
          v-model="doc.kind"
        >
          <option
            v-for="(label, k) in LEGAL_LABELS"
            :key="k"
            :value="k"
          >
            {{ label }}
          </option>
        </select>
        <label for="doc-version">Nova versão <span class="hint">Ex.: 1.0. Não pode repetir uma versão já publicada.</span></label>
        <input
          id="doc-version"
          v-model="doc.version"
          required
          maxlength="40"
        >
        <label for="doc-content">Texto completo</label>
        <textarea
          id="doc-content"
          v-model="doc.content"
          required
          minlength="20"
          rows="8"
        />
        <label
          for="doc-draft"
          class="check"
        >
          <input
            id="doc-draft"
            v-model="doc.isDraft"
            type="checkbox"
          >
          Marcar como rascunho (texto ainda sem revisão jurídica)
        </label>
        <p class="warning">
          Publicar é definitivo: versões não podem ser editadas nem apagadas. Quem entrar ou aceitar convite depois disso aceita esta versão.
        </p>
        <button type="submit">
          Publicar versão
        </button>
      </form>
    </section>
  </main>
</template>
