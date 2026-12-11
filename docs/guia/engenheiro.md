# Guia do engenheiro / responsável técnico (RT)

> `APP_NAME` = nome configurado do produto. "(depois do merge do #N)" = recurso ainda em PR aberto.

## O que o sistema faz e o que continua com o profissional habilitado
- O sistema registra. A decisão técnica é do responsável técnico habilitado.
- Fechar RDO, aprovar ou reprovar FVS e a ciência do cliente são **assinatura eletrônica simples** (Lei 14.063/2020), com data e hora do servidor e hash. Não é assinatura qualificada, não é laudo, não substitui ART/RRT/TRT.
- Modelos de FVS são ponto de partida: valide com o RT antes de usar. O sistema não traz nem confere requisito normativo.
- ART/RRT/TRT: emissão e baixa são feitas no conselho. O sistema não confere número nem autenticidade.
- O RDO é o "Diário de obra (RDO)". Não use "Livro de Ordem".
- Para aprovar FVS, seu cadastro precisa de "Pode validar serviços" (o administrador concede).

## Tarefas comuns

### 1. Acompanhar a EAP e o progresso
1. Na obra, abra "EAP e progresso".
2. Toque no serviço. Informe "Percentual executado (%)" (ou quantidade) e "Salvar progresso".
3. Ao reduzir o valor, a "Justificativa da redução" é obrigatória.
4. Mudar status: botões "Suspender", "Não se aplica", "Cancelar", "Reabrir", "Retomar" e "Desfazer" pedem justificativa.
5. Avanço físico = o que foi executado. Avanço validado = só serviços concluídos e, quando a inspeção é exigida, com FVS aprovada.

### 2. Montar ou ajustar modelos de FVS
1. No painel de "Qualidade (FVS e NC)", abra "Modelos de FVS da empresa".
2. "Novo modelo": nome e categoria. "Editar itens": marque "Obrigatório" e "Exige foto" e "Adicionar item".
3. "Salvar rascunho" e depois "Publicar versão". Cada publicação cria versão nova; FVS já feitas não mudam.
4. Modelos marcados "Sugestão — validar com o RT" exigem sua revisão.

### 3. Fazer uma FVS
1. Em "Qualidade (FVS e NC)", em "Serviços com inspeção", escolha o modelo e toque em "Iniciar FVS" (ou "Continuar FVS").
2. Responda cada item: "Conforme", "Não conforme" ou "Não se aplica". Anexe fotos do serviço.
3. "Salvar respostas".
4. Conclua com "Aprovar FVS" ou "Reprovar FVS". Reprovar e "Descartar FVS" exigem motivo. Ao reprovar, informe a gravidade da NC: Baixa, Média, Alta ou Crítica.
5. O resultado fica em "Histórico de FVS" com hash SHA-256.

### 4. Tratar não conformidades (NC)
1. Reprovar uma FVS abre uma NC. Também dá para "Registrar NC" manualmente.
2. "Editar NC": causa provável, ação corretiva, responsável, prazo e "Visível ao cliente".
3. Avance com os botões da NC ("Marcar resolvida", "Encerrar", "Voltar para correção"). Em "Pedir reinspeção" do serviço, o ciclo recomeça.

### 5. Fechar o RDO
1. Na obra, abra "Diário de obra (RDO)" e escolha a data ("Abrir dia").
2. Preencha clima e condição (Manhã/Tarde), efetivo (função, origem, pessoas) e "Sem atividade no dia", se for o caso.
3. "Salvar rascunho". Depois "Fechar RDO" (precisa de internet e de rascunho salvo). Fechar registra o dia e não substitui a sua conferência.
4. Correção posterior: "Registrar adendo". Não se edita RDO fechado.
5. Equipamentos e anotações extras (depois do merge do #29). PDF do RDO: "Exportar RDOs em PDF" (depois do merge do #12).

### 6. Registrar ART, RRT e TRT
1. Na obra, abra "ART, RRT e TRT" e "Novo registro".
2. Preencha tipo, número, profissional, conselho, atividades técnicas e situação. "PDF (opcional)" anexa o comprovante.
3. "Salvar registro". Confira número e autenticidade no conselho.

### 7. Publicar ao cliente
1. Na EAP, "Registrar fotografia agora" e "Publicar ao cliente".
2. Documentos: "Publicar versão". Fotos: "Mostrar ao cliente".
3. Avisos escritos: "Avisos ao cliente" (depois do merge do #17 e #19). Linguagem simples, sem prometer conformidade.
4. Relatórios PDF e link compartilhável: "Relatórios PDF" (depois do merge do #21).

### 8. Outros (dependem de PR)
- Serviço que exige inspeção: o botão passa a "Concluir e enviar para inspeção" (depois do merge do #26).
- "Histórico interno" da obra (depois do merge do #28).

## Sem internet (modo offline)
- Funciona sem sinal: salvar progresso e status, tirar fotos, salvar rascunho do RDO.
- Exigem internet: fechar RDO, adendo, aprovar/reprovar FVS, publicar ao cliente, editar estrutura da EAP.
- O envio acontece com o app aberto.
- Os itens pendentes ficam no aparelho, sem cifra, até serem enviados. Não saia com pendências em aparelho compartilhado ou de terceiros; envie antes.
- Topo da tela mostra "itens salvos no aparelho". Toque em "Enviar agora" com internet. Com erro: "Tentar de novo" ou "Descartar".
- Erro em RDO: "Ver dados locais do RDO" antes de "Descartar dados locais".
- "Sair" avisa se há itens não enviados. A fila não é apagada; sai no próximo login seu.

## Privacidade
- Não escreva dados de saúde, CPF nem nomes de trabalhadores em RDO, FVS, NC ou avisos. Relato de acidente identificável não entra.
- Fotos ao cliente saem sem localização. "Serviço oculto" (fica coberto depois: concreto, tubulação embutida, impermeabilização) guarda o original, com localização, só para administrador e engenheiro. A versão publicada ao cliente sai sem localização.
- O cliente só vê o que foi publicado.
- Vale para todo campo de texto (Local, Descrição, justificativas, motivo de reprovação, avisos): não escreva saúde, CPF nem nomes de trabalhadores.
- Sem GPS não quer dizer sem identificação: não fotografe pessoas, documentos, telas ou placas com dados.
- Convite: confira o e-mail e dê o papel mínimo necessário.
