# Guia do administrador

> `APP_NAME` = nome configurado do produto. Textos entre aspas são os da tela.
> "(depois do merge do #N)" = recurso ainda em PR aberto; pode não aparecer na sua versão.

## O que o sistema faz e o que continua com o profissional habilitado
- `APP_NAME` organiza obra, EAP, RDO, FVS, fotos e o que o cliente vê. Não confere norma nem projeto.
- Fechamento do RDO, aprovação de FVS e ciência do cliente são **assinatura eletrônica simples** (Lei 14.063/2020), com data e hora do servidor. Não são assinatura qualificada, laudo, nem substituem ART/RRT/TRT.
- ART, RRT e TRT: o sistema só guarda o registro. A emissão e a baixa são feitas no conselho profissional.
- Modelos de FVS são ponto de partida. Quem valida é o responsável técnico (RT).
- O RDO é o "Diário de obra (RDO)". Não use o nome "Livro de Ordem".

## Tarefas comuns

### 1. Entrar
1. Abra o app e vá em "Entrar".
2. Digite o e-mail e toque em "Enviar link de acesso".
3. Abra o e-mail **neste aparelho** e toque no link. Ele vale pouco tempo e só uma vez.

### 2. Criar a empresa
1. Na tela inicial, toque em "Criar empresa".
2. Preencha "Seu nome" e "Nome da empresa". "Razão social" e "CNPJ" são opcionais.
3. Leia e aceite os documentos legais exibidos e toque em "Criar empresa". O botão só libera depois do aceite.

### 3. Convidar equipe e clientes
1. No painel da empresa, abra "Equipe e clientes".
2. Em "Convidar pessoa", confira o e-mail antes de enviar e escolha o papel mínimo necessário: Engenheiro(a) / RT, Colaborador(a), Cliente ou Administrador.
3. Toque em "Gerar link de convite". O link aparece só uma vez, vale 72 horas e funciona uma única vez.
4. Toque em "Copiar link" e envie por canal direto à pessoa, não por grupo. "Cancelar convite" revoga o link.
5. Em "Pessoas", marque "Pode validar serviços" só para quem for o RT.

### 4. Cadastrar cliente e dar acesso ao portal
1. No painel, em "Obras", toque em "Clientes" e depois em "Novo cliente".
2. Preencha nome, tipo de pessoa, e-mail e telefone. CPF/CNPJ é opcional.
3. Toque em "Salvar cliente".
4. Na linha do cliente, toque em "Conceder acesso ao portal" e envie o link. "Revogar acesso e convites" tira o acesso.

### 5. Cadastrar a obra
1. No painel, toque em "Nova obra" e preencha Identificação, Classificação, Imóvel e legal, e Datas.
2. Toque em "Salvar obra".
3. Na obra, em "Vincular cliente", escolha o cliente. Em "Atribuir colaborador", escolha quem trabalha nela.
4. Em "Documentos", use "Enviar PDF". Só vai ao cliente o que você publicar ("Publicar versão"). "Despublicar documento" tira do portal.
5. Atenção aos avisos de ART/RRT/TRT e alvará no topo da obra. Confirme com o RT.

### 6. Montar a EAP
1. Na obra, abra "EAP e progresso".
2. Para partir de um modelo: em "Templates", escolha o modelo (DEMONSTRATIVO, editável) e toque em "Aplicar".
3. Ou use "Incluir item": nome, tipo (Grupo ou Serviço), peso, medição. O peso define quanto cada serviço conta no avanço da obra; "Não se aplica" tira o serviço do cálculo. Marque "Exige inspeção para contar como validado" quando couber.
4. Editar estrutura exige internet.

### 7. Publicar o andamento ao cliente
1. Na EAP, em "Fotografias do progresso", toque em "Registrar fotografia agora" (o sistema também registra uma por semana, domingo 23h).
2. Toque em "Publicar ao cliente". O cliente só vê a última fotografia publicada.
3. Marque "Visível ao cliente" só nos itens e fotos que podem aparecer.
4. Avisos por escrito: "Avisos ao cliente" na obra (depois do merge do #17 e #19). Opções: "Guardar como rascunho", "Publicar agora" ou "Agendar".

### 8. Recursos que dependem de PR
- "Relatórios PDF" (depois do merge do #21). "Criar link" pede "Validade em dias" (de 1 a 30; começa em 7). O link não exige login: qualquer pessoa com ele abre o relatório até vencer ou ser revogado com "Revogar". "Retirar do portal" tira o relatório do cliente e dos links.
- "Exportar dados" no painel, só administrador: "Solicitar exportação" (depois do merge do #22). O arquivo contém dados pessoais e os originais de serviço oculto com GPS. Guarde em local com acesso restrito, não envie por WhatsApp nem por e-mail comum, não repasse a terceiros e apague a cópia quando não for mais necessária.
- "Histórico interno" da obra (depois do merge do #28).
- "Exportar RDOs em PDF" (depois do merge do #12).

## Sem internet (modo offline)
- Fechar RDO, publicar ao cliente e gerar PDF exigem internet. Fechar o RDO registra o dia e não substitui a conferência do RT.
- O envio acontece com o app aberto.
- Se o topo mostrar "itens salvos no aparelho" ou "envios com erro", abra o app com internet e toque em "Enviar agora". "Ver" lista os itens.
- Item com erro: "Tentar de novo" ou "Descartar". Só descarte se o engenheiro mandar.
- "Sair" avisa quando há itens não enviados. Eles ficam no aparelho até a mesma pessoa entrar de novo. Prefira enviar antes de sair.
- Aparelho compartilhado: os itens de outra pessoa ficam guardados no aparelho até ela entrar. A empresa deve combinar um aparelho por pessoa.
- Os itens pendentes ficam no aparelho, sem cifra, até serem enviados. Não saia com pendências em aparelho compartilhado ou de terceiros; envie antes.

## Privacidade
- Não escreva CPF, dados de saúde nem nomes de trabalhadores em anotações, RDO ou avisos.
- A foto publicada ao cliente sai sem localização. O original, com localização, fica restrito a administrador e engenheiro.
- O cliente só vê o que foi publicado.
- Convite e link de acesso são pessoais. Não publique em grupos.
- Dê a cada pessoa só o papel de que precisa.
- Vale para todo campo de texto (Local, Descrição, justificativas, motivo de reprovação, avisos): não escreva saúde, CPF nem nomes de trabalhadores.
- Sem GPS não quer dizer sem identificação: não fotografe pessoas, documentos, telas ou placas com dados.
