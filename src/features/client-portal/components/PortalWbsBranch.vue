<script setup lang="ts">
import { formatPercent, serviceStatusDisplay } from '../labels'
import type { PortalWbsTreeItem } from '../snapshot'
import PortalBadge from './PortalBadge.vue'

defineOptions({ name: 'PortalWbsBranch' })

defineProps<{
  items: PortalWbsTreeItem[]
  projectId: string
  depth?: number
}>()

const emit = defineEmits<{
  openHiddenHelp: []
}>()
</script>

<template>
  <template
    v-for="item in items"
    :key="item.node.id"
  >
    <li
      v-if="item.node.kind === 'group'"
      class="portal-wbs-subgroup"
      :style="{ paddingLeft: `${16 + (depth ?? 0) * 16}px` }"
    >
      <span>{{ item.node.name }}</span>
      <span class="portal-wbs-pct">{{ formatPercent(item.node.physical) }}</span>
    </li>
    <PortalWbsBranch
      v-if="item.node.kind === 'group' && item.children.length"
      :items="item.children"
      :project-id="projectId"
      :depth="(depth ?? 0) + 1"
      @open-hidden-help="emit('openHiddenHelp')"
    />

    <li
      v-if="item.node.kind === 'service'"
      class="portal-wbs-service"
      :style="{ paddingLeft: `${16 + (depth ?? 0) * 16}px` }"
    >
      <div class="portal-row-between">
        <span class="portal-wbs-service__name">{{ item.node.name }}</span>
        <PortalBadge
          :label="serviceStatusDisplay(item.node).label"
          :variant="serviceStatusDisplay(item.node).variant"
        />
      </div>

      <div class="portal-wbs-service__meta">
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
            @click="emit('openHiddenHelp')"
          >
            O que é isso?
          </button>
        </template>

        <RouterLink
          v-if="item.node.photo_count > 0"
          :to="{ path: `/portal/obras/${projectId}/fotos`, query: { servico: item.node.id } }"
          class="portal-link-action"
        >
          Ver fotos ({{ item.node.photo_count }})
        </RouterLink>
      </div>
    </li>
  </template>
</template>
