# Guia do engenheiro / responsável técnico (RT)

> Textos entre aspas são os da tela.
> Modelos marcados **DEMONSTRATIVO** ou "Sugestão — validar com o RT" são exemplos, não requisito normativo.

## O que o app faz e o que continua com o profissional habilitado
- O app registra. A decisão técnica é do responsável técnico habilitado.
- Fechar RDO, concluir (aprovar ou reprovar) FVS e a ciência do cliente são **assinatura eletrônica simples** (Lei 14.063/2020), com data e hora do servidor e código verificador (hash, uma "impressão digital" do registro). Não são assinatura qualificada, não são laudo e não substituem ART/RRT/TRT, nem norma da ABNT.
- O servidor grava a data e a hora em que recebeu cada foto e registro. O horário da foto na tela é o do celular de quem tirou (se o celular não informou, aparece a hora do envio). Não são prova técnica, laudo nem perícia.
- Siglas: EAP (lista de serviços da obra), RDO (diário de obra), FVS (ficha de verificação de serviço) e NC (não conformidade: registro de algo que não passou na inspeção).
- Modelos de FVS são ponto de partida: valide-os tecnicamente antes de usar. O app não traz nem confere requisito normativo.
- ART/RRT/TRT: emissão e baixa são feitas no conselho. O app não confere número nem autenticidade.
- O nome na tela é "Diário de obra (RDO)".
- Para aprovar ou reprovar FVS, seu cadastro precisa de "Pode validar serviços" (o administrador concede).

## Tarefas comuns

### Primeiro acesso
Abra o link de convite que o administrador mandou, no mesmo aparelho que você vai usar (é o "link do convite": vale 72 horas e até você aceitar; não é o "link de acesso" que chega por e-mail a cada entrada, que vale pouco tempo e só uma vez), toque em "Entrar para aceitar" e siga até "Aceitar convite" (informe o "Nome completo" e marque "Li e aceito" nos termos de uso e na política de privacidade). Se, depois do link de acesso, o app abrir na tela inicial em vez do convite, abra o link do convite de novo. Se o link abrir em outro navegador e não entrar, volte ao app, digite o "Código do e-mail" (vem no mesmo e-mail) e toque em "Entrar com o código". Depois, para entrar: "Entrar", o seu e-mail e o link que chegar nele.

### 1. Acompanhar a EAP e o progresso
1. Na obra, abra "EAP e progresso".
2. Toque no serviço. Informe "Percentual executado (%)" (ou quantidade).
3. Se o valor for menor que o anterior, escreva a "Justificativa da redução".
4. Toque em "Salvar progresso".
5. Mudar status (pedem justificativa, exceto "Iniciar", "Concluir" e "Retomar"): "Suspender" pausa o serviço; "Não se aplica" e "Cancelar" tiram o serviço do cálculo do avanço; "Reabrir" volta um serviço concluído; "Retomar" continua um suspenso; "Desfazer" volta de "Não se aplica" ou "Cancelar".
6. Avanço físico = o que foi executado. Avanço validado = só serviços concluídos e, quando a inspeção é exigida, com FVS aprovada.

### 2. Montar ou ajustar modelos de FVS
1. Na obra, abra "Qualidade (FVS e NC)" e, nela, "Modelos de FVS da empresa".
2. Em "Novo modelo", informe nome e categoria e toque em "Criar modelo".
3. Toque em "Editar itens". Para cada verificação, toque em "Adicionar item" e marque "Obrigatório" e "Exige foto" quando couber. O modelo tem no máximo 100 itens: ao chegar nele, "Adicionar item" fica desativado e o app avisa.
4. "Salvar rascunho" e depois "Publicar versão". Cada publicação cria versão nova; FVS já feitas não mudam.
5. Modelos marcados "Sugestão — validar com o RT" (DEMONSTRATIVO) exigem sua revisão antes do uso.

### 3. Fazer uma FVS
1. A FVS aparece para serviço que exige inspeção e já teve a execução finalizada pela equipe ("Execução finalizada", status "Aguardando inspeção" na EAP). Em "Qualidade (FVS e NC)", em "Serviços com inspeção", escolha o modelo e toque em "Iniciar FVS". Se você já começou uma ficha, o botão é "Continuar FVS" (e não pede o modelo).
2. Responda cada item: "Conforme", "Não conforme" ou "Não se aplica". "Não conforme" e "Não se aplica" pedem uma justificativa. Anexe fotos do serviço; item marcado "foto obrigatória" precisa da foto no próprio item (uma foto geral da ficha não vale).
3. "Salvar respostas".
4. Conclua com "Aprovar FVS" ou "Reprovar FVS". Reprovar e "Descartar FVS" exigem motivo. Ao reprovar, informe a gravidade da NC: Baixa, Média, Alta ou Crítica. "Reprovar FVS" é para o serviço com defeito e abre uma NC. "Descartar FVS" encerra a FVS sem aprovar nem reprovar o serviço: ela fica no histórico e não abre NC.
5. O resultado fica em "Histórico de FVS" com código verificador de integridade (hash SHA-256: uma conferência técnica opcional, que você não precisa usar no dia a dia).

### 4. Tratar não conformidades (NC)
1. Reprovar uma FVS abre uma NC. Também dá para "Registrar NC" manualmente.
2. "Editar NC": causa provável, ação corretiva, responsável, prazo e "Visível ao cliente".
   - Se outra pessoa mudou o mesmo campo enquanto você editava, o app avisa e mostra o que está gravado; o seu texto continua na tela. Salvar de novo grava o seu por cima; cancelar mantém o da outra pessoa.
3. Quando a correção em campo estiver feita, avance a NC pelos botões "Passar para …" (Em análise, Em correção, Aguardando reinspeção). "Marcar resolvida" só aparece quando a NC está "Aguardando reinspeção". Use "Voltar para correção" se não estiver boa e "Encerrar" só ao final. Para pedir reinspeção, a NC precisa estar "Em correção" e com a "Ação corretiva" preenchida; sem isso o app recusa. O pedido já passa a NC para "Aguardando reinspeção", e a aprovação da nova FVS a marca como resolvida sozinha.
4. Para conferir o serviço de novo, no serviço reprovado, toque em "Iniciar correção" e depois em "Pedir reinspeção": o ciclo da FVS recomeça. Se houver NC desse serviço, preencha antes a "Ação corretiva" dela (veja "4. Tratar não conformidades (NC)").

### 5. Fechar o RDO
1. Na obra, abra "Diário de obra (RDO)" e escolha a data ("Abrir dia").
2. Preencha clima e condição (Manhã/Tarde), efetivo (função, origem e quantidade de pessoas: só o número, nunca o nome) e "Sem atividade no dia", se for o caso.
3. "Equipamentos": toque em "Adicionar equipamento" e informe "Equipamento", "Origem" ("Próprio" ou "Locado ou de terceiro") e "Quantidade (unidades)"; "Remover equipamento" tira a linha. Pode deixar em branco. Se houver RDO anterior, o app pode copiar a lista dele: confira o que está hoje na obra. "Outras anotações" (opcionais): "Materiais recebidos", "Visitas", "Ocorrências", "Pendências" e "Plano do dia seguinte". Não escreva nomes de trabalhadores, CPF nem dados de saúde ou de acidentes.
4. "Salvar rascunho". Depois "Fechar RDO" (precisa de internet e de rascunho salvo). Fechar registra o dia e não substitui a sua conferência.
5. Correção posterior: "Registrar adendo". RDO fechado não se edita.
6. "Exportar RDOs em PDF" (só administrador e engenheiro): na tela do "Diário de obra (RDO)", escolha "Data inicial" e "Data final" (até 31 dias; só entram RDOs fechados), toque em "Gerar PDF" e depois em "Baixar PDF". Precisa de internet. O link de download vale poucos minutos; se vencer, o primeiro toque só renova o link: toque em "Baixar PDF" de novo. O app mostra o código de integridade (SHA-256) do arquivo, para conferir depois: o código do arquivo tem de ser igual a este.

### 6. Registrar ART, RRT e TRT
1. Na obra, abra "ART, RRT e TRT" e toque em "Novo registro".
2. Preencha tipo, número, profissional, conselho, atividades técnicas e situação. "PDF (opcional)" anexa o comprovante, ou use "Usar PDF já enviado".
3. "Salvar registro". Confira número e autenticidade no conselho.
4. Para corrigir, toque em "Editar registro". Se mudar o tipo ou o número, o PDF do registro antigo não vale mais: anexe o do novo registro ou escolha outro PDF já enviado, senão o app recusa. Ao trocar de registro com algo digitado ou um PDF escolhido, o app pergunta antes de descartar.

### 7. Publicar ao cliente
1. Na obra, abra "EAP e progresso" e vá até "Fotografias do progresso". "Registrar fotografia agora" guarda o percentual de avanço da obra naquele momento (não é foto de câmera). Depois, na lista dessa mesma parte, "Publicar ao cliente".
2. Documentos: "Publicar versão". Ao enviar o PDF, se o app disser "O arquivo mudou depois do primeiro envio", o primeiro envio já tinha sido gravado. O app já mostra o documento gravado: em "Documento" escolha "Nova versão de …" e envie o arquivo certo, que entra como outra versão. Se mandar de novo com "Criar documento", nasce um segundo documento com o mesmo título. Fotos: "Mostrar ao cliente".
3. Avisos por escrito: na obra, toque em "Avisos ao cliente" (administrador e engenheiro). Preencha "Tipo", "Título" e "Texto ao cliente" e, em "Quando publicar", escolha "Guardar como rascunho", "Publicar agora" ou "Agendar" (informe "Publicar em") e toque no botão de baixo ("Salvar rascunho", "Publicar agora" ou "Agendar publicação"). Com "Publicar agora" ou "Agendar", o app abre uma confirmação: confirme ou toque em "Voltar e revisar". Para agendar, escolha um horário com pelo menos 6 minutos de antecedência; senão o app recusa e manda usar "Publicar agora". Mantenha a hora do celular em automático: com o relógio atrasado 6 minutos ou mais, o aviso pode sair na hora e o app diz "O relógio deste aparelho parece atrasado: o servidor publicou o aviso agora, no portal." Rascunho e aviso agendado podem ser editados com "Editar". Depois de publicado, o aviso não se edita: use "Arquivar", confirme em "Arquivar aviso" e publique um aviso de correção. O app alerta se o texto parece ter CPF, CNPJ, e-mail ou telefone: revise antes de publicar. Use linguagem simples e não prometa conformidade; o aviso não substitui laudo, ART/RRT/TRT nem aceite formal.
4. Relatórios: na obra, toque em "Relatórios PDF". Escolha "Tipo", "Início" e "Fim" (a data final não pode ser depois de hoje; em obra arquivada não dá para gerar relatório nem criar link, só abrir, revogar links e retirar do portal). Para conferir antes, gere sem marcar "Publicar no portal e permitir compartilhamento" e abra o PDF; só se estiver certo e o cliente puder ver, gere de novo com a opção marcada (marcada, o relatório chega ao cliente assim que é gerado). Se alguém liberar uma foto depois da prévia, ela entra no PDF publicado: gere uma prévia nova antes de publicar. Depois de publicado, o relatório não se edita. Em "Criar link", preencha antes "Validade em dias": prefira o menor prazo e envie direto à pessoa. "Revogar" cancela o link, e "Retirar do portal" tira o relatório do cliente e dos links.
5. "Ciência do cliente", na tela da obra, mostra quem deu ciência de cada aviso ou relatório, e quando. Só administrador e engenheiro veem. Confirma só a leitura. Não é aprovação técnica nem aceite da obra, e não substitui laudo ou ART/RRT/TRT.

### 8. Histórico interno
- Na obra, toque em "Histórico interno": linha do tempo de auditoria, visível só para administrador e engenheiro. Inclui as respostas dos itens de FVS; textos livres, como observações e justificativas, não aparecem.

## Antes de ir para área sem sinal
> **Leve papel.** O login vale cerca de 1 hora depois da última vez com internet. Se o app for reaberto ou recarregado sem internet depois disso, tudo fica **só para leitura**. O celular pode recarregar o app sozinho, por exemplo quando você troca de aplicativo ou fica com a tela apagada. Por isso, depois de cerca de 1 hora sem internet, não conte com o registro no app.

1. Com internet: entre no app (na primeira vez, aceite antes o convite) e abra a obra, a tela "EAP e progresso" e o "Diário de obra (RDO)": é isso que guarda os dados no aparelho para usar sem sinal. Abrir o RDO já guarda o dia de hoje; confira a "Data do RDO".
2. Vá para a área sem sinal com o app aberto na "EAP e progresso" ou no "Diário de obra (RDO)", e não feche sem precisar.
3. Não toque em "Sair": esse botão desconecta a sua conta. Para parar de usar o app, salve e troque de aplicativo.
4. Sem sinal, para ir da EAP ao RDO, salve e toque em "Voltar à obra": aparecem os botões "RDO" e "EAP (serviços da obra)" da cópia guardada.
5. Se o app fechar sem sinal, abra de novo e escolha a obra em "Obras guardadas neste aparelho".

Instalar no celular, abrir sem internet, modo só para leitura e atualização do app: veja o [guia do colaborador](colaborador.md#instalar-o-app-no-celular). Vale igual para você. **No iPhone, por enquanto, use o Safari sem instalar.**

## Sem internet (modo offline)
- Funciona sem sinal: salvar progresso e status, tirar fotos, salvar rascunho do RDO.
- Exigem internet: fechar RDO, adendo, aprovar/reprovar FVS, publicar ao cliente, editar estrutura da EAP.
- O envio só acontece com o app aberto.
- Os itens pendentes ficam no aparelho **sem proteção extra** (sem criptografia) até serem enviados. Em aparelho compartilhado ou de terceiros, envie tudo antes e não deixe nada pendente. **Evite sair da conta** ("Sair") com itens pendentes: eles ficam guardados, mas sem internet você só entra de novo quando o sinal voltar. Salve antes: se houver texto não salvo, o app pergunta, e o que você confirmar descartar se perde (no RDO, o app ainda tenta guardar o rascunho).
- O topo mostra "itens salvos no aparelho". Quando a internet voltar, deixe o app aberto e a tela acesa: o envio começa sozinho. Se não começar, toque em "Enviar agora". Com erro, toque em "Ver": "Tentar de novo" ou "Descartar" (pergunta antes e apaga de vez). Foto recusada com internet continua no aparelho, na barra de envios.
- Erro em RDO: "Ver dados locais do RDO" antes de "Descartar dados locais".
- "Sair" avisa se há itens não enviados. Os itens ficam guardados e são enviados no seu próximo login.
- "Sair" sem internet funciona, mas apaga a cópia da EAP e do RDO deste aparelho, e entrar de novo exige internet. Os itens não enviados continuam guardados.

## Se der errado
- **"Tentar novamente":** busca de novo os dados da tela. Não reenvia o que está no aparelho (isso é "Enviar agora", ou "Tentar de novo" na lista de itens com erro).
- **"Nova versão disponível":** salve o que estiver digitando e só depois toque em "Atualizar". Texto não salvo se perde se você confirmar; itens já salvos no aparelho continuam guardados. Se aparecer "Copie antes o link gerado nesta tela", copie o link antes de atualizar.
- **"A obra não foi salva":** ela mudou depois que você abriu a tela, ou o seu acesso mudou. Anote o que digitou (recarregar descarta), recarregue a página e salve de novo.
- **"Aprovar FVS" não aparece:** falta "Pode validar serviços" no seu cadastro (peça ao administrador), ou a execução do serviço ainda não foi finalizada, ou outra pessoa já tem a FVS em preenchimento.
- **Item com erro de envio:** "Tentar de novo". Na EAP, o aviso "Envio guardado neste aparelho com erro" lista o serviço e as tentativas. Se repetir, anote o texto do erro e o horário e avise quem conduz o piloto.
- **Reprovou por engano:** a FVS não se edita. Com o serviço reprovado, toque em "Iniciar correção" e depois em "Pedir reinspeção" para fazer uma FVS nova, e anote o motivo.
- **Aprovou por engano:** a tela não tem botão para desfazer nem para refazer uma FVS aprovada. Avise o administrador e, para deixar registrado, use "Registrar NC" e explique o que aconteceu.
- **NC marcada "Resolvida" por engano:** enquanto estiver "Resolvida", use "Cancelar NC" (só administrador e engenheiro; pede o motivo). Depois de "Encerrar" ou "Cancelar NC", a NC não se edita nem se apaga: use "Registrar NC" e, em "Descrição", cite o título da NC antiga e explique o erro.
- **RDO fechado com erro:** "Registrar adendo".
- **Publicou algo que não devia:** "Despublicar documento" no documento, "Retirar do portal" no relatório, "Ocultar do cliente" na foto, ou "Arquivar" no aviso escrito (e publique um aviso de correção). Depois, avise o administrador.

## Privacidade (LGPD)
- Não escreva dados de saúde, CPF nem nomes de trabalhadores em RDO, FVS, NC ou avisos. Relato de acidente identificável não entra. Vale para todo campo de texto (Local, Descrição, justificativas, motivo de reprovação, avisos).
- Dados de clientes e de terceiros: use só o necessário e não repasse.
- Não fotografe pessoas, documentos, telas ou placas com dados. Foto ao cliente sai sem o ponto de GPS do celular (o "Local" digitado pode aparecer), mas isso não impede reconhecer quem aparece nela.
- "Serviço oculto" (fica coberto depois: armação antes de concretar, tubulação embutida, impermeabilização, fundação enterrada) guarda o original, com localização, só para administrador e engenheiro. A versão publicada ao cliente sai sem o ponto de GPS.
- O cliente só vê o que foi publicado.
- Convite: confira o e-mail e dê o papel mínimo necessário.
- Pedido sobre os seus dados pessoais: o contato aparece em "Meu perfil" (se a empresa ainda não o divulgou no app, fale com o administrador).
