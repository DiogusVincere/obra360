<script setup lang="ts">
// Cabeçalho de página no formato de carimbo de prancha: título + células rótulo/valor.
defineProps<{
  title: string
  subtitle?: string
  cells?: Array<{ label: string; value: string | number }>
}>()
</script>

<template>
  <header class="stamp">
    <div class="stamp-title">
      <h1>{{ title }}</h1>
      <p v-if="subtitle">
        {{ subtitle }}
      </p>
    </div>
    <dl
      v-for="c in cells ?? []"
      :key="c.label"
      class="stamp-cell"
    >
      <dt>{{ c.label }}</dt>
      <dd>{{ c.value }}</dd>
    </dl>
  </header>
</template>
