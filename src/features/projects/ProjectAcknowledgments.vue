<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { supabase } from '@/services/supabase'
import { formatDateTime } from '@/shared/lib/format'
import type { Database } from '@/shared/types/database'

type TrailRow = Database['public']['Functions']['list_project_acknowledgments']['Returns'][number]

const props = defineProps<{ orgId: string; projectId: string }>()
const pageSize = 50
const rows = shallowRef<TrailRow[]>([])
const loading = ref(false)
const failed = ref(false)
const hasMore = ref(false)

const items = computed(() => {
  const grouped = new Map<string, { key: string; target: TrailRow; entries: Map<string, TrailRow> }>()
  for (const row of rows.value) {
    const key = row.target_type + ':' + row.target_id
    let item = grouped.get(key)
    if (!item) {
      item = { key, target: row, entries: new Map() }
      grouped.set(key, item)
    }
    if (row.acknowledgment_id) item.entries.set(row.acknowledgment_id, row)
  }
  return Array.from(grouped.values())
})

function dateTime(value: string) {
  return formatDateTime(value).replace(', ', ' ')
}

async function load() {
  if (loading.value) return
  loading.value = true
  failed.value = false
  try {
    const { data, error } = await supabase.rpc('list_project_acknowledgments', {
      p_org: props.orgId, p_project: props.projectId, p_limit: pageSize, p_offset: rows.value.length,
    })
    if (error) throw error
    rows.value = [...rows.value, ...(data ?? [])]
    hasMore.value = (data?.length ?? 0) === pageSize
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section aria-labelledby="project-acknowledgments-heading">
    <h2 id="project-acknowledgments-heading">
      Ciência do cliente
    </h2>
    <p>
      A ciência registra a leitura do conteúdo como assinatura eletrônica simples com trilha (Lei 14.063/2020).
      A assinatura qualificada é uma modalidade distinta. A ciência confirma somente a leitura, sem aceite definitivo da obra
      ou renúncia a direitos. A aprovação técnica cabe ao profissional habilitado.
    </p>
    <p
      v-if="loading"
      role="status"
    >
      Carregando ciências do cliente…
    </p>
    <p
      v-if="failed"
      role="alert"
    >
      Não foi possível carregar a trilha de ciência.
    </p>
    <p v-if="!loading && !failed && !items.length">
      Nenhum aviso ou relatório publicado.
    </p>
    <ul
      v-if="items.length"
      aria-label="Avisos e relatórios publicados"
    >
      <li
        v-for="{ key, target, entries } in items"
        :key="key"
      >
        <h3>{{ target.title }}</h3>
        <p>Publicado em <time :datetime="target.published_at">{{ dateTime(target.published_at) }}</time> (Brasília)</p>
        <p v-if="!entries.size">
          Nenhuma ciência registrada.
        </p>
        <ul
          v-else
          aria-label="Registros de ciência"
        >
          <li
            v-for="entry in entries.values()"
            :key="entry.acknowledgment_id"
          >
            <strong>{{ entry.signer_name || 'Conta sem nome cadastrado' }}</strong>
            <time :datetime="entry.acknowledged_at">{{ dateTime(entry.acknowledged_at) }}</time> (Brasília)
            <dl>
              <dt>ID da conta que deu ciência</dt>
              <dd><code>{{ entry.signer_id }}</code></dd>
              <dt>Hash do registro</dt>
              <dd><code v-if="entry.record_hash">{{ entry.record_hash }}</code><span v-else>Indisponível</span></dd>
              <dt>Hash do conteúdo</dt>
              <dd><code>{{ entry.content_hash }}</code></dd>
            </dl>
          </li>
        </ul>
      </li>
    </ul>
    <button
      v-if="failed || hasMore"
      type="button"
      :disabled="loading"
      @click="load"
    >
      {{ failed ? 'Tentar novamente' : 'Carregar mais' }}
    </button>
  </section>
</template>

<style scoped>
time {
  margin-inline-start: 0.3em;
}
code {
  overflow-wrap: anywhere;
}
</style>
