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
  </footer>
</template>
