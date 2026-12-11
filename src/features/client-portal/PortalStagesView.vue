<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import PortalBadge from './components/PortalBadge.vue'
import PortalWbsBranch from './components/PortalWbsBranch.vue'
import { PORTAL_PROJECT_KEY } from './context'
import { formatPercent, formatTimestampDate, serviceStatusDisplay } from './labels'
import { buildPortalWbsTree, filterPortalWbsTree, type WbsFilterKey } from './snapshot'

const ctx = inject(PORTAL_PROJECT_KEY)
if (!ctx) throw new Error('PortalStagesView exige PortalProjectLayout')

const project = ctx.project
const activeFilter = ref<WbsFilterKey>('all')
const expandedGroups = ref<Set<string>>(new Set())

const filters: Array<{ key: WbsFilterKey; label: string }> = [
  { key: 'all', label: 'Todas' },
  { key: 'progress', label: 'Em execução' },
  { key: 'done', label: 'Concluídas' },
  { key: 'validated', label: 'Validadas' },
  { key: 'hidden', label: 'Serviços ocultos' },
]

const snapshot = computed(() => project.value?.published_snapshot ?? null)
const fullTree = computed(() => buildPortalWbsTree(snapshot.value?.nodes ?? []))
const filteredTree = computed(() => filterPortalWbsTree(fullTree.value, activeFilter.value))

// Grupos em andamento iniciam abertos para agilizar a leitura no celular (04-orcamento-desempenho.md §4).
watch(
  fullTree,
  (items) => {
    const next = new Set<string>()
    for (const item of items) {
      if (item.node.kind === 'group') {
        const phys = item.node.physical ?? 0
        if (phys > 0 && phys < 100) next.add(item.node.id)
      }
    }
    if (next.size === 0 && items[0]?.node.kind === 'group') next.add(items[0].node.id)
    expandedGroups.value = next
  },
  { immediate: true },
)

function isGroupOpen(groupId: string): boolean {
  return activeFilter.value !== 'all' || expandedGroups.value.has(groupId)
}

function toggleGroup(groupId: string) {
  const next = new Set(expandedGroups.value)
  if (next.has(groupId)) next.delete(groupId)
  else next.add(groupId)
  expandedGroups.value = next
}
</script>

<template>
  <section
    v-if="project"
    aria-labelledby="portal-stages-title"
  >
    <h1
      id="portal-stages-title"
      class="portal-page-title"
    >
      Etapas da obra
    </h1>
    <p class="portal-page-lead">
      <template v-if="snapshot">
        Acompanhe o avanço publicado por etapa (publicado em {{ formatTimestampDate(snapshot.published_at) }}).
        Somente itens liberados ao cliente são exibidos.
      </template>
      <template v-else>
        Nenhuma etapa foi publicada pelo responsável técnico até o momento.
      </template>
    </p>

    <template v-if="snapshot && fullTree.length > 0">
      <div
        class="portal-chips-row"
        role="group"
        aria-label="Filtrar etapas por situação"
      >
        <button
          v-for="filter in filters"
          :key="filter.key"
          type="button"
          class="portal-chip"
          :class="{ 'portal-chip--hidden': filter.key === 'hidden' }"
          :aria-pressed="activeFilter === filter.key"
          @click="activeFilter = filter.key"
        >
          {{ filter.label }}
        </button>
      </div>

      <div
        v-if="filteredTree.length === 0"
        class="portal-card"
      >
        <p
          class="portal-meta"
          style="margin: 0"
        >
          Nenhum serviço encontrado para o filtro selecionado.
        </p>
      </div>

      <template v-else>
        <template
          v-for="item in filteredTree"
          :key="item.node.id"
        >
          <article
            v-if="item.node.kind === 'group'"
            class="portal-wbs-group"
          >
            <h2 class="sr-only">
              {{ item.node.name }}
            </h2>
            <button
              type="button"
              class="portal-wbs-trigger"
              :aria-expanded="isGroupOpen(item.node.id)"
              :aria-controls="`portal-stage-panel-${item.node.id}`"
              :aria-describedby="item.includesUnpublished ? `portal-stage-note-${item.node.id}` : undefined"
              @click="toggleGroup(item.node.id)"
            >
              <span class="portal-wbs-head">
                <span class="portal-wbs-title">
                  {{ isGroupOpen(item.node.id) ? '▾' : '▸' }} {{ item.node.name }}
                </span>
                <span class="portal-wbs-pct">{{ formatPercent(item.node.physical) }}</span>
              </span>
              <span
                class="portal-progress-track"
                aria-hidden="true"
              >
                <span
                  class="portal-progress-fill"
                  style="display: block"
                  :style="{ width: `${Math.min(100, Math.max(0, item.node.physical ?? 0))}%` }"
                />
              </span>
              <span class="portal-meta">
                {{ item.completedCount }} de {{ item.serviceCount }}
                {{ item.serviceCount === 1 ? 'serviço concluído ou validado' : 'serviços concluídos ou validados' }}
              </span>
              <span
                v-if="item.includesUnpublished"
                :id="`portal-stage-note-${item.node.id}`"
                class="portal-meta"
              >
                Inclui serviços ainda não publicados
              </span>
            </button>

            <ul
              :id="`portal-stage-panel-${item.node.id}`"
              class="portal-wbs-list"
              :hidden="!isGroupOpen(item.node.id)"
            >
              <PortalWbsBranch
                :items="item.children"
                :project-id="project.project_id"
                @open-hidden-help="ctx.openHiddenWorkHelp()"
              />
            </ul>
          </article>

          <article
            v-else
            class="portal-card"
          >
            <div class="portal-row-between">
              <span class="portal-wbs-service__name">{{ item.node.name }}</span>
              <PortalBadge
                :label="serviceStatusDisplay(item.node).label"
                :variant="serviceStatusDisplay(item.node).variant"
              />
            </div>
            <div
              class="portal-wbs-service__meta"
              style="margin-top: 8px"
            >
              <span
                v-if="serviceStatusDisplay(item.node).key === 'progress' && item.node.physical !== null"
                class="portal-meta"
              >
                Avanço: <strong>{{ formatPercent(item.node.physical) }}</strong>
              </span>
              <template v-if="item.node.is_hidden_work">
                <PortalBadge
                  label="Serviço oculto"
                  variant="hidden"
                />
                <button
                  type="button"
                  class="portal-help-btn"
                  @click="ctx.openHiddenWorkHelp()"
                >
                  O que é isso?
                </button>
              </template>
              <RouterLink
                v-if="item.node.photo_count > 0"
                :to="{ path: `/portal/obras/${project.project_id}/fotos`, query: { servico: item.node.id } }"
                class="portal-link-action"
              >
                Ver fotos ({{ item.node.photo_count }})
              </RouterLink>
            </div>
          </article>
        </template>
      </template>
    </template>

    <div
      v-else
      class="portal-card"
    >
      <p
        class="portal-meta"
        style="margin: 0"
      >
        Quando o engenheiro publicar a próxima atualização de progresso com etapas visíveis, elas aparecerão aqui.
      </p>
    </div>
  </section>
</template>
