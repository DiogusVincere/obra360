<script setup lang="ts">
// Canal do titular de dados (LGPD, US-33). O e-mail vem de config.privacyContactEmail (implantação, já validado), passado
// por quem usa. Sem e-mail, nada de contato inventado.
defineProps<{ email: string }>()
</script>

<template>
  <p class="privacy-contact">
    <template v-if="email">
      Solicitações sobre seus dados pessoais (LGPD): <a :href="`mailto:${email}`">{{ email }}</a>.
    </template>
    <template v-else>
      O e-mail para solicitações sobre dados pessoais (LGPD) ainda não foi divulgado neste app.
    </template>
  </p>
</template>
