# Teste do app em celular real (Android e iPhone)

> Lista para **uma pessoa seguir sozinha**, depois do deploy, uma vez num Android e uma vez num iPhone. Leva cerca de 30 minutos por aparelho (estimativa, ainda não cronometrada).
> Use **só** a empresa e a obra marcadas **DEMONSTRATIVO**. Nunca dado de cliente real. Não fotografe pessoas, documentos, telas nem placas com dados.
> O que o iPhone faz diferente só aparece onde está escrito no código, nos ADRs ou nos guias do projeto. Onde é só hipótese, está dito.

## Antes de começar

- [ ] O deploy já foi feito e o site abre no celular, com o endereço combinado.
- [ ] Existe uma empresa e uma obra **DEMONSTRATIVO**, com ao menos 1 serviço **em andamento** (abaixo de 100%, nem finalizado nem cancelado), e você entra como **administrador** (precisa de "Fechar RDO" e do PDF).
- [ ] O serviço está **visível ao cliente**: abra o serviço e, se o botão disser "Mostrar ao cliente", toque nele.
- [ ] Um **cliente de teste** (um segundo e-mail seu), pronto antes do passo 9:
  1. No painel, em "Obras", toque em "Clientes" e em "Novo cliente". Preencha "Nome ou razão social" (por exemplo, Cliente DEMONSTRATIVO) e "E-mail" (o seu segundo e-mail) e toque em "Salvar cliente".
  2. Na linha do cliente, toque em "Conceder acesso ao portal", em "Copiar link" e abra o link num navegador do **computador** (não no celular do teste). Toque em "Entrar para aceitar", entre com o segundo e-mail e aceite (guia do cliente).
  3. Na obra, em "Vínculos da obra", escolha o cliente em "Cliente a vincular" e toque em "Vincular cliente".
  Sem esse cliente, pule o 9C e anote "não testado".
- [ ] Wi-Fi ou dados do celular ligados (os passos 2, 3 e 6 precisam de internet).
- [ ] Você tem acesso ao e-mail da conta **no próprio celular**.
- [ ] O e-mail de acesso traz o código de 6 dígitos (os modelos de e-mail foram colados na Supabase). Se o e-mail trouxer só o link, **pare**: o teste de entrada pelo código não funciona.
- [ ] Para o passo 8, alguém precisa poder publicar uma versão nova do app enquanto você testa. Combine antes.
- [ ] Papel e caneta, para anotar. Tire print só de tela **sem dados pessoais** (cubra e-mails e nomes).

**O que é "falhou":** apareceu uma mensagem de erro; ou o item continuou como "salvo no aparelho" depois de uns 5 minutos com internet; ou o que está em "Deve aparecer" não aconteceu. Anote e siga para o passo seguinte, sem repetir o passo mais de uma vez.

**O que anotar se algo falhar (em qualquer passo):** o aparelho (marca e modelo), a versão do sistema (Android ou iOS), o navegador e a versão, o número do passo, o horário, o texto exato que apareceu na tela e um print sem dado pessoal.

## 1. Instalar o app na tela inicial

**Android (Chrome)**
1. Abra o endereço do app no Chrome. Toque nos três pontinhos, no canto de cima, à direita.
2. Toque em "Instalar app" ou "Adicionar à tela inicial" (o nome varia conforme o aparelho).
3. Abra pelo ícone novo.
- **Deve aparecer:** o app abre em tela cheia, sem a barra do navegador, na página inicial.
- **Se falhar, anote:** se a opção existe no menu, o nome dela e o que acontece ao abrir o ícone.

**iPhone (Safari)**
1. Abra o endereço do app no **Safari** (não por dentro do WhatsApp). Toque em "Compartilhar" e em "Adicionar à Tela de Início".
2. Abra pelo ícone novo.
- **Deve aparecer:** o app abre pelo ícone.
- **No iPhone, é diferente:** o iPhone costuma guardar os dados do ícone separados dos do Safari (guia do colaborador), então o que você fizer no Safari pode não aparecer no ícone. **Use o ícone até o fim do teste.**
- **Se falhar, anote:** se o ícone abriu o app ou a página do Safari.

## 2. Entrar pelo código do e-mail

1. No app aberto **pelo ícone**, toque em "Entrar", digite o seu e-mail no campo "E-mail" e toque em "Enviar link de acesso".
2. Abra o e-mail no celular. **Não toque no link.** Copie o código de 6 dígitos.
3. Volte ao app, digite o código em "Código do e-mail" e toque em "Entrar com o código".
- **Deve aparecer:** a página inicial da empresa, já com você conectado.
- **No iPhone, é diferente:** o link do e-mail abre no Safari, não no app instalado; por isso o e-mail traz também o código (roteiro de implantação, #116). Se você tocasse no link no iPhone, ele entraria no Safari, não no ícone.
- **Se falhar, anote:** se o e-mail chegou, em quanto tempo, se trazia o código e a mensagem do app ao digitar o código (por exemplo "E-mail ou código não conferem").

## 3. Abrir uma obra DEMONSTRATIVO e guardar a cópia

1. Em "Obras", toque na obra DEMONSTRATIVO.
2. Abra "EAP e progresso" e espere cerca de um minuto. Volte à obra e abra "Diário de obra (RDO)" (abrir o RDO guarda o dia de hoje; confira a "Data do RDO").
- **Deve aparecer:** a lista de serviços e o formulário do dia, sem erro.
- **Se falhar, anote:** a tela, o horário e o texto do erro.

## 4. Modo avião: abrir o app e ver a cópia

**Antes de ligar o modo avião:** confirme que o app foi aberto **com internet** pelo ícone (passo 3) e espere cerca de um minuto. Se ligar o avião logo depois de instalar, o navegador pode mostrar uma página de erro por não ter guardado o app ainda; nesse caso, anote e repita desde o passo 3, esperando mais.

1. Feche o app (tire-o da lista de aplicativos abertos do celular) e ligue o **modo avião**.
2. Abra o app pelo ícone.
3. Na página inicial, em "Obras guardadas neste aparelho", toque em "RDO" e depois em "EAP (serviços da obra)".
- **Deve aparecer:** os dois abrem, com a data da cópia salva e o aviso de que os dados podem estar desatualizados.
- **Se falhar, anote:** se apareceu "Nenhuma obra guardada neste aparelho" ou uma página de erro do navegador. Desligue o modo avião, espere um pouco e repita o passo 3.

## 5. Modo avião: tirar foto, lançar progresso, preencher o RDO

Continue em modo avião, com o app aberto na "EAP e progresso".
1. **Foto:** abra um serviço, vá até "Fotos", preencha "Local (pavimento, cômodo, elemento)", marque "Serviço oculto" e "Visível ao cliente" (a caixa aparece para administrador e engenheiro; desmarcada, o cliente não vê a foto) e toque em "Tirar foto". Tire a foto de um objeto qualquer (não de pessoa).
   - **Deve aparecer:** a etiqueta "salvo no aparelho" (sem sinal, o envio fica para depois).
2. **Progresso:** abra o serviço e, em "Percentual executado (%)", digite um valor maior que o atual. Toque em "Salvar progresso".
   - **Deve aparecer:** o valor guardado e o topo mostrando "N itens salvos no aparelho" (com um só, "1 item salvo no aparelho").
3. **RDO:** salve e toque em "Voltar à obra"; abra "Diário de obra (RDO)". Preencha, em "Clima e condição de trabalho": "Clima · Manhã" = Ensolarado, "Clima · Tarde" = Nublado e "Condição de trabalho" da Manhã e da Tarde = Praticável. Em "Efetivo", toque em "Adicionar função" e preencha "Função" (por exemplo, Pedreiro), "Origem" (Própria) e "Pessoas" (2). Toque em "Salvar rascunho".
   - **Deve aparecer:** o rascunho salvo. "Fechar RDO" **não** funciona sem internet. Se "Salvar rascunho" recusar, anote a mensagem.
4. Feche o app (tire da lista de aplicativos abertos) e **abra de novo, ainda em modo avião**.
   - **Deve aparecer:** o que você registrou continua lá, ainda como salvo no aparelho. Se aparecer a faixa "Sem conexão e com o login vencido…", o login passou de cerca de 1 hora: o app fica só para leitura (veja o guia do colaborador).
- **Se falhar, anote:** qual dos três itens sumiu e a mensagem exata.

## 6. Voltar a rede e conferir que tudo foi enviado, sem repetir

1. Desligue o modo avião, **deixe o app aberto e a tela acesa**.
2. Espere até 1 minuto. Se nada mudar, toque em "Enviar agora" (no topo).
- **Deve aparecer:** o topo mostra "Enviando…", depois os itens saem de "salvo no aparelho" e, no fim, "Tudo enviado" (que some depois de cerca de 10 segundos; se perdeu, use as três conferências abaixo).
- **Confira que nada se repetiu:**
  - a foto aparece **uma vez** na lista de "Fotos" do serviço;
  - o progresso tem o valor que você digitou (não o dobro nem o antigo);
  - o RDO tem **um** rascunho para o dia.
- **No iPhone, é diferente:** o app não usa envio em segundo plano (o ADR-0003 diz que o iOS não tem "Background Sync"). O envio ocorre ao abrir ou retomar o app e com ele aberto. Por isso o passo 1 pede o app aberto e a tela acesa.
- **Se falhar, anote:** o que ficou como "erro no envio" (toque em "Ver" e depois em "Tentar de novo") e o texto do erro.

## 7. Fechar o RDO e baixar o PDF

1. **Antes, recarregue o RDO:** volte à obra e abra "Diário de obra (RDO)" de novo. "Fechar RDO" só fica ativo com internet, sem nada salvo no aparelho e sem alteração sem salvar (e sem envio com erro). Se estiver cinza, volte ao passo 6. Então toque em "Fechar RDO" e confirme (só administrador e engenheiro).
2. Na mesma tela, em "Exportar RDOs em PDF", escolha "Data inicial" e "Data final" (só entram RDOs fechados), toque em "Gerar PDF" e depois em "Baixar PDF".
- **Deve aparecer:** "PDF pronto…" e o arquivo abrindo ou baixando. O app mostra o código de integridade (SHA-256) do arquivo.
- **Se o link vencer** (vale poucos minutos): o primeiro toque só renova ("Link renovado. Toque em Baixar PDF de novo."); toque de novo.
- **No iPhone:** abra o PDF e confira que as páginas aparecem. Não há comportamento do iPhone documentado no projeto para este passo: anote o que acontecer.
- **Atenção:** a geração real do PDF (Cloudflare) ainda **não foi testada fora do computador**. Este é o primeiro teste. Se "Gerar PDF" passar de 2 minutos ou falhar, anote o horário e a mensagem da tela.

## 8. Receber uma atualização do app

1. Com o app aberto (e com internet), peça a quem publica para **publicar uma versão nova**.
2. Espere alguns minutos ou volte ao app.
- **Deve aparecer:** o aviso "Nova versão disponível" com o botão "Atualizar". O app **não** se atualiza sozinho.
3. Toque em "Atualizar".
- **Deve aparecer:** o app recarrega na versão nova.
- **Itens parados:** com internet o app envia na hora, então quase nunca sobra item salvo para o app perguntar. Se aparecer a pergunta sobre itens salvos, toque em "Atualizar agora" e confira que eles continuam lá depois. Se não aparecer, anote "sem item salvo, pergunta não testada" e siga (a perda de itens na atualização está coberta por testes automáticos no computador). Variante opcional e frágil: faça este passo **antes** do 6, com o modo avião ligado e itens salvos, ligue só o Wi-Fi e toque em "Atualizar" antes de o envio terminar.
- **Se falhar, anote:** se o aviso nunca apareceu (e há quanto tempo), se o botão não fez nada e o que ficou na tela.

## 9. Câmera e localização: permitir e negar

O app **não pede localização por conta própria**. Quando a foto é tirada, ele lê a hora e a posição que o **aplicativo de câmera do celular** gravou dentro da foto (se a câmera estiver marcando localização). Por isso o teste é sobre as permissões do celular.

**A. Permitir a câmera:** no passo 5, a câmera do celular abriu quando você tocou em "Tirar foto". Anote se pediu permissão na primeira vez.

**B. Negar a câmera:** nas configurações do celular, procure "Câmera" (ou o Chrome, o Safari ou o app do Obra360 na lista de aplicativos; o caminho muda conforme o aparelho) e tire a permissão. Volte ao app e toque em "Tirar foto".
- **O que anotar:** o app **não tem tela própria** para câmera negada; quem responde é o celular ou o navegador. Anote o que aparecer e se o formulário perdeu o que você digitou. O app confere "Local" **antes** de abrir a câmera, para a foto não se perder.

**C. Localização marcada ou não na foto:**
1. Com a câmera marcando localização, tire uma foto num serviço "Serviço oculto" (com "Local" preenchido). Anote que aceitou.
2. Desligue a marcação de localização da câmera (nas configurações do celular), tire outra e anote se aceitou do mesmo jeito (o app não exige o GPS: a posição só fica guardada se a câmera a gravar).
3. O app **não mostra** latitude e longitude em nenhuma tela. O que se confere é o lado do cliente (entre como o cliente de teste, num navegador do **computador**; para a foto aparecer, o serviço precisa estar "Mostrar ao cliente" e a foto "Visível ao cliente", como no passo 5.1; se não aparecer, anote "foto não apareceu para o cliente"): no portal, a foto traz "Baixar foto (sem GPS)" e o texto de que as fotos exibidas e baixadas não contêm dados de localização. Se tiver um segundo e-mail como cliente de teste, baixe uma foto e abra no aplicativo de fotos do celular: **não deve mostrar localização**.
- **Se falhar, anote:** se a foto baixada pelo cliente mostrou localização (isso é grave: pare o piloto e avise).

## Fim do teste

- [ ] Todas as anotações de falha ficaram com aparelho, versão, passo, horário e texto exato.
- [ ] Você apagou os prints que tinham dado pessoal.
- [ ] Você escreveu, para cada aparelho, o que **funcionou** e o que **não funcionou**, em uma linha por passo. O roteiro do piloto só libera a instalação no celular depois que esse teste der certo num Android e num iPhone reais (`docs/guia/roteiro-piloto.md`).
