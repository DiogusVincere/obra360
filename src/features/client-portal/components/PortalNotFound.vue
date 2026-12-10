<script setup lang="ts">
import PortalBadge from './PortalBadge.vue'
</script>

<template>
  <section
    class="portal-card portal-centered-card"
    aria-labelledby="portal-not-found-title"
  >
    <div style="margin-bottom: 10px">
      <PortalBadge
        label="Não encontrado"
        variant="idle"
      />
    </div>
    <h1
      id="portal-not-found-title"
      class="portal-page-title"
    >
      Obra não encontrada
    </h1>
    <p class="portal-page-lead">
      A obra solicitada pode ter sido removida ou não estar vinculada à sua conta.
    </p>
    <div>
      <RouterLink
        to="/portal/obras"
        class="portal-btn-primary"
      >
        Voltar para minhas obras
      </RouterLink>
    </div>
  </section>
</template>
