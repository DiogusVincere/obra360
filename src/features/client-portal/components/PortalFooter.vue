<script setup lang="ts">
import { config } from '@/shared/config'
</script>

<template>
  <footer
    class="portal-legal-footer"
    aria-label="Informações sobre responsabilidades"
  >
    <h2>Sobre as informações deste portal</h2>
    <ul>
      <li>
        <strong>O que este portal ({{ config.appName }}) faz:</strong> organiza e apresenta o avanço publicado,
        as fotos selecionadas, as atualizações e os documentos compartilhados pela empresa responsável pela obra.
      </li>
      <li>
        <strong>O que continua com o profissional habilitado:</strong> execução, fiscalização presencial, critérios
        técnicos, conformidade com projetos e normas aplicáveis, emissão e baixa de ART/RRT/TRT no conselho de classe
        e garantias contratuais ou legais da obra.
      </li>
      <li>
        <strong>Separação de papéis:</strong> acompanhamento de avanço físico, conferência técnica do engenheiro,
        confirmação de leitura e aceite definitivo da obra são etapas distintas.
      </li>
    </ul>
    <!-- Mesmo texto de PrivacyContact.vue (US-33), sem importá-lo: compartilhado, ele viraria um arquivo a mais no portal. -->
    <p class="privacy-contact">
      <template v-if="config.privacyContactEmail">
        Solicitações sobre seus dados pessoais (LGPD):
        <a :href="`mailto:${config.privacyContactEmail}`">{{ config.privacyContactEmail }}</a>.
      </template>
      <template v-else>
        O e-mail para solicitações sobre dados pessoais (LGPD) ainda não foi divulgado neste app.
      </template>
    </p>
  </footer>
</template>
