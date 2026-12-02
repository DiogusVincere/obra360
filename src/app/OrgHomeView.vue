<script setup lang="ts">
defineProps<{ orgId: string }>()
</script>

<template>
  <main class="page">
    <h1>Painel</h1>
    <p>Obras, EAP e registros de campo chegam nos próximos módulos.</p>
    <RouterLink :to="`/org/${orgId}/membros`">
      Equipe e clientes
    </RouterLink>
  </main>
</template>
