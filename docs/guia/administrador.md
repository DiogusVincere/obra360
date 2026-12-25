# Guia do administrador

> Textos entre aspas são os da tela.
> Exemplos e modelos marcados **DEMONSTRATIVO** são só para treinar: não use como dado real.
> **Algo não funciona?** Veja o [atendimento do piloto](atendimento-piloto.md): o que fazer por sintoma e o que nunca fazer.

## O que o app faz e o que continua com o profissional habilitado
- O app organiza obra, EAP (lista de serviços da obra), RDO (diário de obra), FVS (ficha de verificação de serviço), fotos e o que o cliente vê. Não confere norma nem projeto.
- Fechar o RDO, concluir uma FVS e a ciência do cliente são **assinatura eletrônica simples** (Lei 14.063/2020), com data e hora do servidor. Não são assinatura qualificada, não são laudo e não substituem ART, RRT ou TRT, nem norma da ABNT.
- O servidor grava a data e a hora em que recebeu cada foto e registro. O horário da foto na tela é o do celular de quem tirou (se o celular não informou, aparece a hora do envio). Não são prova técnica, laudo nem perícia.
- ART, RRT e TRT: o app só guarda o registro. Emissão e baixa são feitas no conselho profissional.
- Modelos de FVS são ponto de partida. Quem valida é o responsável técnico (RT). Quem aprova ou reprova a FVS é o RT com "Pode validar serviços", não o administrador.
- O nome na tela é "Diário de obra (RDO)".

## Tarefas comuns

### 1. Entrar
Se você recebeu um convite para uma empresa que já existe, **não use a seção 2** (Criar a empresa): abra o link do convite, toque em "Entrar para aceitar" e siga até "Aceitar convite" (informe o "Nome completo" e marque "Li e aceito").
1. Abra o app e vá em "Entrar".
2. Digite o e-mail e toque em "Enviar link de acesso".
3. Abra o e-mail **neste aparelho** e toque no **link de acesso** (o do e-mail). Ele vale pouco tempo e só uma vez. Se o link abrir em outro navegador e não entrar, volte ao app, digite o "Código do e-mail" (vem no mesmo e-mail) e toque em "Entrar com o código".

### 2. Criar a empresa
1. Na página inicial do app, toque em "Criar empresa".
2. Preencha "Seu nome" e "Nome da empresa". "Razão social" e "CNPJ" são opcionais (o CNPJ pode ter letras, no formato novo da Receita).
3. Leia e aceite os documentos legais exibidos e toque em "Criar empresa". O botão só libera depois do aceite.
4. Se a internet cair e você tocar de novo, o app confere antes se a empresa já foi criada. Se achar uma com o mesmo nome, abre essa. Se achar com outro nome (você corrigiu o nome), mostra "A empresa … já foi criada na tentativa anterior" com "Abrir …" e "Criar outra mesmo assim"; toque no segundo só se quiser mesmo uma empresa nova.
5. Para corrigir depois a razão social ou o CNPJ, abra no painel da empresa "Dados da empresa" (só o administrador vê), ajuste e toque em "Salvar dados". O CNPJ pode ir com ou sem pontuação e, no formato novo da Receita, com letras nas 12 primeiras posições; se o formato não bater, o campo avisa antes de salvar. Apagar o campo deixa o dado em branco. O nome da empresa não muda por aqui.

### 3. Convidar a equipe (RT e colaboradores)
1. No painel da empresa, abra "Equipe e clientes".
2. Em "Convidar pessoa", confira o e-mail antes de enviar e escolha o papel mínimo necessário: Engenheiro(a) / RT, Colaborador(a) ou Administrador (esta opção só aparece para quem é administrador). **Para o cliente, use o passo 4**, não este.
3. Toque em "Gerar link de convite". O **link do convite** vale 72 horas e deixa de valer quando a pessoa aceita (antes disso ela pode abrir de novo); ele só aparece nesta tela. Não é o **link de acesso** que chega por e-mail a cada entrada: esse vale pouco tempo e só uma vez.
4. Toque em "Copiar link" e envie por canal direto à pessoa, não por grupo. Enquanto a tela estiver aberta, o link também fica em "Convites gerados"; se sair da tela, ele não aparece mais (só o estado do convite) e é preciso gerar outro. "Cancelar convite" derruba o link e o app avisa "Convite de … cancelado."
5. Em "Pessoas", marque "Pode validar serviços" só para quem for o RT. Só o administrador, ou quem já valida, concede essa permissão; engenheiro(a) sem ela só pode retirar. A caixa de um administrador só outro administrador muda.
6. Para tirar o acesso de alguém: na linha da pessoa em "Pessoas", toque em "Suspender" (acesso parado, com os vínculos de obra guardados) ou em "Retirar" (acesso encerrado). O app pergunta antes e diz o efeito: a pessoa perde o acesso na hora, o que ela ainda não tinha enviado do aparelho é recusado pelo servidor e os convites que ela criou e ninguém usou deixam de valer. Quem foi retirado só volta por um novo convite e começa sem obras. Engenheiro(a) com permissão de gerenciar usuários suspende e retira colaboradores e engenheiros; só o administrador mexe em outro administrador e reativa. Ninguém altera a própria linha, e o cliente se trata em "Clientes".
7. Para devolver o acesso de quem está "Suspenso": toque em "Reativar" na linha dela (só o administrador). Ela volta com as obras que tinha.
8. **Tenha dois administradores.** A empresa sempre precisa de um administrador ativo: o app recusa suspender ou retirar o último (aviso "Esta é a única pessoa administradora ativa da empresa…"). E se o único administrador perder o acesso ao e-mail, ninguém da empresa consegue recuperar o acesso dele por esta tela; convide uma segunda pessoa de confiança com o papel Administrador assim que a empresa estiver criada.

### 4. Cadastrar o cliente e dar acesso ao portal
Ordem: cadastre o cliente (itens 1 a 3), depois cadastre a obra e vincule o cliente a ela (passo 5) e só então conceda o acesso (item 4), para ele já encontrar a obra ao entrar.
1. No painel, em "Obras", toque em "Clientes" e depois em "Novo cliente".
2. Preencha só o necessário: nome, tipo de pessoa, e-mail e telefone. CPF/CNPJ é opcional: só preencha se precisar.
3. Toque em "Salvar cliente".
4. Na linha do cliente, toque em "Conceder acesso ao portal". Aparece o "Link do convite": toque em "Copiar link" e envie direto ao cliente (vale até o cliente aceitar e só fica na tela enquanto você não sair dela; se perder, conceda de novo). Se a pessoa já tem conta, aparece "Conta existente vinculada ao cliente" e não há link para copiar: avise o cliente para entrar normalmente. "Revogar acesso e convites" tira o acesso.

### 5. Cadastrar a obra
1. No painel, toque em "Nova obra" e preencha Identificação, Classificação, Imóvel e legal, e Datas. Em "Imóvel e legal", o "Endereço" é só da equipe; "Bairro" e "Cidade" (com a "UF") o cliente vê no portal; sem bairro nem cidade, nada aparece.
2. Toque em "Salvar obra".
3. Na obra, em "Vincular cliente", escolha o cliente. Em "Atribuir colaborador", escolha quem trabalha nela.
4. Em "Documentos", use "Enviar PDF". Só vai ao cliente o que for publicado ("Publicar versão"). "Despublicar documento" tira do portal. Se o app disser "O arquivo mudou depois do primeiro envio", o primeiro envio já tinha sido gravado. O app já mostra o documento gravado: em "Documento" escolha "Nova versão de …" e envie o arquivo certo, que entra como outra versão. Se mandar de novo com "Criar documento", nasce um segundo documento com o mesmo título.
5. Veja os avisos de ART/RRT/TRT e alvará no topo da obra e confirme com o RT.

### 6. Montar a EAP
1. Na obra, abra "EAP e progresso".
2. Para partir de um modelo: em "Modelos", escolha o modelo (DEMONSTRATIVO, editável) e toque em "Aplicar".
3. Ou use "Incluir item": nome, tipo (Grupo, que agrupa serviços, como "Fundação"; ou Serviço, a tarefa executada, como "Escavação"), peso e medição. O peso define quanto cada serviço conta no avanço da obra. "Não se aplica" tira o serviço do cálculo.
4. "Exige inspeção para contar como validado": quem decide quais serviços precisam de inspeção é o RT. Combine com ele antes de marcar.
5. Editar estrutura exige internet.

### 7. Publicar o andamento ao cliente
Combine com o RT o que pode ser publicado. O app não confere o conteúdo.
1. Antes de publicar, marque "Visível ao cliente" só nos itens que podem aparecer: a visibilidade de um item da EAP só entra na **próxima** fotografia publicada. Numa foto de câmera já salva, use "Mostrar ao cliente" na própria foto.
2. Na EAP, em "Fotografias do progresso", toque em "Registrar fotografia agora". Essa é uma "fotografia" do percentual de avanço da obra, não uma foto de câmera. O app também registra uma por semana (domingo, 23h).
3. Toque em "Publicar ao cliente". O cliente só vê a última fotografia publicada.
4. Avisos por escrito: na obra, toque em "Avisos ao cliente" (administrador e engenheiro). Preencha "Tipo", "Título" e "Texto ao cliente" e, em "Quando publicar", escolha "Guardar como rascunho", "Publicar agora" ou "Agendar" (informe "Publicar em") e toque no botão de baixo ("Salvar rascunho", "Publicar agora" ou "Agendar publicação"). Com "Publicar agora" ou "Agendar", o app abre uma confirmação: confirme ou toque em "Voltar e revisar". Para agendar, escolha um horário com pelo menos 6 minutos de antecedência; senão o app recusa e manda usar "Publicar agora". Mantenha a hora do celular em automático: com o relógio atrasado 6 minutos ou mais, o aviso pode sair na hora e o app diz "O relógio deste aparelho parece atrasado: o servidor publicou o aviso agora, no portal." Rascunho e aviso agendado podem ser editados com "Editar". Depois de publicado, o aviso não se edita: use "Arquivar", confirme em "Arquivar aviso" e publique um aviso de correção. O app alerta se o texto parece ter CPF, CNPJ, e-mail ou telefone: revise antes de publicar. Use linguagem simples e não prometa conformidade; o aviso não substitui laudo, ART/RRT/TRT nem aceite formal.

### 8. Exportar e consultar
- "Exportar dados" no painel, só administrador: "Solicitar exportação". Você recebe um arquivo ZIP (uma pasta compactada, que se abre no computador), disponível por 24 horas em "Histórico de exportações". Para baixar, toque em "Gerar links" e baixe cada parte (pode vir em mais de um arquivo ZIP). Cada link vale 2 minutos; se vencer, use "Gerar novos links". O app não envia e-mail. Dá para pedir até 3 exportações a cada 24 horas, uma por vez. O arquivo contém dados pessoais e os originais de serviço oculto (etapa que depois fica coberta) com localização, e não tem senha. Guarde em local com acesso restrito, não envie por WhatsApp nem por e-mail comum, não repasse a terceiros e apague a cópia quando não precisar mais.
- "Histórico interno" (botão na obra): linha do tempo de auditoria da obra, visível só para administrador e engenheiro. Textos livres, como observações e justificativas, não aparecem nela.
- "Exportar RDOs em PDF" (só administrador e engenheiro): na tela do "Diário de obra (RDO)", escolha "Data inicial" e "Data final" (até 31 dias; só entram RDOs fechados), toque em "Gerar PDF" e depois em "Baixar PDF". Precisa de internet. O link de download vale poucos minutos; se vencer, o primeiro toque só renova o link: toque em "Baixar PDF" de novo. O app mostra o código de integridade (SHA-256) do arquivo: uma "impressão digital" para conferir depois: se alguém questionar o PDF, o código do arquivo tem de ser igual a este. Você não precisa fazer nada com ele no dia a dia.

### 9. Relatórios PDF e ciência do cliente
1. Na obra, toque em "Relatórios PDF". Em "Gerar relatório PDF", escolha "Tipo", "Início" e "Fim": até 7 dias no semanal e até 31 no mensal e no fotográfico, com no máximo 60 fotos. A data final não pode ser depois de hoje. Em obra arquivada não dá para gerar relatório nem criar link; dá para abrir, revogar links e retirar do portal.
2. **Para conferir antes**, gere **sem** marcar "Publicar no portal e permitir compartilhamento": o PDF fica só para a equipe.
3. Toque em "Gerar PDF" e depois em "Abrir PDF". Confira o conteúdo. Precisa de internet.
   Se estiver certo e o cliente puder ver, gere de novo **com** a opção marcada: marcada, o relatório chega ao cliente assim que é gerado. Se alguém liberar uma foto depois da prévia, ela entra no PDF publicado: gere uma prévia nova antes de publicar. O publicado não se edita: se achar erro, toque em "Retirar do portal" e gere um novo.
4. Em "Criar link", preencha antes "Validade em dias" (de 1 a 30; começa em 7) e depois toque no botão. **Prefira o menor prazo possível e envie direto à pessoa.** O link não exige login: qualquer pessoa com ele abre o relatório até vencer ou ser revogado com "Revogar". Quem abriu o relatório logo antes ainda pode baixá-lo por alguns segundos, e a cópia já baixada não é recolhida.
5. "Retirar do portal" tira o relatório do cliente e dos links. Não dá para desfazer.
6. "Ciência do cliente", na tela da obra, mostra quem deu ciência de cada aviso ou relatório, e quando. Só administrador e engenheiro veem. Confirma só a leitura. Não é aprovação técnica nem aceite da obra, e não substitui laudo ou ART/RRT/TRT.

## Antes de ir para área sem sinal
> **Leve papel.** O login vale cerca de 1 hora depois da última vez com internet. Se o app for reaberto ou recarregado sem internet depois disso, tudo fica **só para leitura**. O celular pode recarregar o app sozinho, por exemplo quando você troca de aplicativo ou fica com a tela apagada. Por isso, depois de cerca de 1 hora sem internet, não conte com o registro no app.

1. Com internet: entre no app e abra a obra, a tela "EAP e progresso" e o "Diário de obra (RDO)". Abrir o RDO já guarda o dia de hoje; confira a "Data do RDO".
2. Vá para a área sem sinal com o app aberto na "EAP e progresso" ou no "Diário de obra (RDO)", e não feche sem precisar.
3. Não toque em "Sair": esse botão desconecta a sua conta. Para parar de usar o app, salve e troque de aplicativo.
4. Sem sinal, para ir da EAP ao RDO, salve e toque em "Voltar à obra": aparecem os botões "RDO" e "EAP (serviços da obra)" da cópia guardada.
5. Se o app fechar sem sinal, abra de novo e escolha a obra em "Obras guardadas neste aparelho".

Instalar no celular, abrir sem internet, modo só para leitura e atualização do app: veja o [guia do colaborador](colaborador.md#instalar-o-app-no-celular). Vale igual para você. **No iPhone, por enquanto, use o Safari sem instalar.**

## Sem internet (modo offline)
- Funciona sem sinal: iniciar e concluir serviço, progresso, fotos e rascunho do RDO.
- Exigem internet: fechar RDO, publicar ao cliente e gerar PDF. Fechar o RDO registra o dia e não substitui a conferência do RT.
- O envio só acontece com o app aberto.
- Se o topo mostrar "itens salvos no aparelho" ou "envios com erro", abra o app com internet e deixe a tela acesa: o envio começa sozinho. Se não começar, toque em "Enviar agora". "Ver" lista os itens.
- Item com erro: toque em "Ver" na barra do topo e use "Tentar de novo" (no RDO, "Ver dados locais do RDO"). "Descartar" só se o engenheiro mandar.
- "Sair" avisa quando há itens não enviados. Eles ficam no aparelho até a mesma pessoa entrar de novo. Prefira enviar antes de sair.
- "Sair" sem internet funciona, mas apaga a cópia da EAP e do RDO deste aparelho, e entrar de novo exige internet. Os itens não enviados continuam guardados.
- Aparelho compartilhado: os itens de outra pessoa ficam guardados até ela entrar. Combine um aparelho por pessoa.
- Os itens pendentes ficam no aparelho **sem proteção extra** (sem criptografia) até serem enviados. Em aparelho compartilhado ou de terceiros, envie tudo antes e não deixe nada pendente. **Evite sair da conta** ("Sair") com itens pendentes: eles ficam guardados, mas sem internet você só entra de novo quando o sinal voltar. Salve antes: se houver texto não salvo, o app pergunta, e o que você confirmar descartar se perde (no RDO, o app ainda tenta guardar o rascunho).

## Se der errado
- **"Tentar novamente":** busca de novo os dados da tela. Não reenvia o que está no aparelho (isso é "Enviar agora", ou "Tentar de novo" na lista de itens com erro).
- **"Nova versão disponível":** salve o que estiver digitando e só depois toque em "Atualizar". Texto não salvo se perde se você confirmar; itens já salvos no aparelho continuam guardados. Se aparecer "Copie antes o link gerado nesta tela", copie o link antes de atualizar.
- **Link de acesso não chegou:** olhe a pasta de spam (lixo eletrônico), confira se o e-mail está certo e peça um novo link.
- **Link de acesso ou convite não abre:** ele vale pouco tempo e só uma vez, e precisa abrir no mesmo aparelho. Peça outro. Para convite, gere um novo em "Equipe e clientes". Se aparecer "A conta … continua aberta neste aparelho", toque em "Sair desta conta e pedir outro link": o convite continua valendo.
- **Enviou convite para o e-mail errado:** use "Cancelar convite" e gere outro.
- **"Fechar RDO" não aparece ou não funciona:** precisa de internet e de rascunho salvo. Fechado, o RDO não se edita; use "Registrar adendo".
- **Itens com erro:** "Tentar de novo". Se repetir, anote o texto do erro e o horário e avise quem conduz o piloto.
- **Publicou sem querer:** use "Despublicar documento" no documento, "Retirar do portal" no relatório, "Ocultar do cliente" na foto, ou "Arquivar" no aviso escrito (e publique um aviso de correção). Depois, avise o RT.
- **Dúvida técnica ou de norma:** pergunte ao RT. O app não responde.

## Privacidade (LGPD)
- Não escreva CPF, dados de saúde nem nomes de trabalhadores em anotações, RDO ou avisos. Vale para todo campo de texto (Local, Descrição, justificativas, motivo de reprovação, avisos).
- Dados de clientes (nome, e-mail, telefone, CPF/CNPJ): cadastre só o necessário e não repasse a terceiros.
- Não fotografe pessoas, documentos, telas ou placas com dados. A foto publicada ao cliente sai sem o ponto de GPS do celular (o "Local" digitado pode aparecer), mas isso não impede que alguém seja reconhecido na imagem. Se saiu pessoa na foto, não publique; peça nova foto.
- O original com localização só é guardado para **serviço oculto**, com acesso restrito a administrador e engenheiro.
- O cliente só vê o que foi publicado.
- Convite e link de acesso são pessoais. Não publique em grupos.
- Dê a cada pessoa só o papel de que precisa.
- Pedido sobre os seus dados pessoais: o contato aparece em "Meu perfil" (se a empresa ainda não o divulgou no app, peça a quem implanta o app para configurá-lo antes do piloto).
