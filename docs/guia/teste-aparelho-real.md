# Teste do app em celular real (Android e iPhone)

> Lista para **uma pessoa seguir sozinha**, depois do deploy, uma vez num Android e uma vez num iPhone. Leva cerca de 30 minutos por aparelho (estimativa, ainda não cronometrada).
> Use **só** a empresa e a obra marcadas **DEMONSTRATIVO**. Nunca dado de cliente real. Não fotografe pessoas, documentos, telas nem placas com dados.
> O que o iPhone faz diferente só aparece onde está escrito no código, nos ADRs ou nos guias do projeto. Onde é só hipótese, está dito.

## Antes de começar

- [ ] O deploy já foi feito e o site abre no celular, com o endereço combinado.
- [ ] Existe uma empresa e uma obra **DEMONSTRATIVO**, com ao menos 1 serviço, e você entra como **administrador** (precisa de "Fechar RDO" e do PDF).
- [ ] Você tem acesso ao e-mail da conta **no próprio celular**.
- [ ] O e-mail de acesso traz o código de 6 dígitos (os modelos de e-mail foram colados na Supabase). Se o e-mail trouxer só o link, **pare**: o teste de entrada pelo código não funciona.
- [ ] Para o passo 8, alguém precisa poder publicar uma versão nova do app enquanto você testa. Combine antes.
- [ ] Papel e caneta, para anotar. Tire print só de tela **sem dados pessoais** (cubra e-mails e nomes).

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

1. Feche o app (tire-o da lista de aplicativos abertos do celular) e ligue o **modo avião**.
2. Abra o app pelo ícone.
3. Na página inicial, em "Obras guardadas neste aparelho", toque em "RDO" e depois em "EAP (serviços da obra)".
- **Deve aparecer:** os dois abrem, com a data da cópia salva e o aviso de que os dados podem estar desatualizados.
- **Se falhar, anote:** se apareceu "Nenhuma obra guardada neste aparelho" ou uma página de erro do navegador. Desligue o modo avião, espere um pouco e repita o passo 3.

## 5. Modo avião: tirar foto, lançar progresso, preencher o RDO

Continue em modo avião, com o app aberto na "EAP e progresso".
1. **Foto:** abra um serviço, vá até "Fotos", preencha "Local (pavimento, cômodo, elemento)", marque "Serviço oculto" e toque em "Tirar foto". Tire a foto de um objeto qualquer (não de pessoa).
   - **Deve aparecer:** a etiqueta "salvo no aparelho" (sem sinal, o envio fica para depois).
2. **Progresso:** abra o serviço e, em "Percentual executado (%)", digite um valor maior que o atual. Toque em "Salvar progresso".
   - **Deve aparecer:** o valor guardado e o topo mostrando "itens salvos no aparelho".
3. **RDO:** salve e toque em "Voltar à obra"; abra "Diário de obra (RDO)". Preencha clima e condição de trabalho (Manhã e Tarde) e, em "Efetivo", uma linha com função, tipo e quantidade. Toque em "Salvar rascunho".
   - **Deve aparecer:** o rascunho salvo. "Fechar RDO" **não** funciona sem internet.
4. Feche o app (tire da lista de aplicativos abertos) e **abra de novo, ainda em modo avião**.
   - **Deve aparecer:** o que você registrou continua lá, ainda como salvo no aparelho. Se aparecer a faixa "Sem conexão e com o login vencido…", o login passou de cerca de 1 hora: o app fica só para leitura (veja o guia do colaborador).
- **Se falhar, anote:** qual dos três itens sumiu e a mensagem exata.

## 6. Voltar a rede e conferir que tudo foi enviado, sem repetir

1. Desligue o modo avião, **deixe o app aberto e a tela acesa**.
2. Espere. Se o envio não começar sozinho, toque em "Enviar agora" (no topo).
- **Deve aparecer:** os itens saem de "salvo no aparelho" e, no fim, "Tudo enviado".
- **Confira que nada se repetiu:**
  - a foto aparece **uma vez** na lista de "Fotos" do serviço;
  - o progresso tem o valor que você digitou (não o dobro nem o antigo);
  - o RDO tem **um** rascunho para o dia.
- **No iPhone, é diferente:** o app não usa envio em segundo plano (o ADR-0003 diz que o iOS não tem "Background Sync"). O envio ocorre ao abrir ou retomar o app e com ele aberto. Por isso o passo 1 pede o app aberto e a tela acesa.
- **Se falhar, anote:** o que ficou como "erro no envio" (toque em "Ver" e depois em "Tentar de novo") e o texto do erro.

## 7. Fechar o RDO e baixar o PDF

1. No "Diário de obra (RDO)", toque em "Fechar RDO" e confirme (só administrador e engenheiro, com internet).
2. Na mesma tela, em "Exportar RDOs em PDF", escolha "Data inicial" e "Data final" (só entram RDOs fechados), toque em "Gerar PDF" e depois em "Baixar PDF".
- **Deve aparecer:** "PDF pronto…" e o arquivo abrindo ou baixando. O app mostra o código de integridade (SHA-256) do arquivo.
- **Se o link vencer** (vale poucos minutos): o primeiro toque só renova ("Link renovado. Toque em Baixar PDF de novo."); toque de novo.
- **No iPhone:** abra o PDF e confira que as páginas aparecem. Não há comportamento do iPhone documentado no projeto para este passo: anote o que acontecer.
- **Atenção:** a geração real do PDF (Cloudflare) ainda **não foi testada fora do computador**. Este é o primeiro teste. Se falhar, anote a mensagem da tela.

## 8. Receber uma atualização do app

1. Com o app aberto (e com internet), peça a quem publica para **publicar uma versão nova**.
2. Espere alguns minutos ou volte ao app.
- **Deve aparecer:** o aviso "Nova versão disponível" com o botão "Atualizar". O app **não** se atualiza sozinho.
3. Antes de tocar, deixe algo salvo no aparelho (por exemplo, um progresso feito offline, como no passo 5). Toque em "Atualizar".
- **Deve aparecer:** se houver itens salvos, o app pergunta; toque em "Atualizar agora". O app recarrega e os itens salvos continuam lá.
- **Se falhar, anote:** se o aviso nunca apareceu (e há quanto tempo), se o botão não fez nada e o que ficou na tela.

## 9. Câmera e localização: permitir e negar

O app **não pede localização por conta própria**. Quando a foto é tirada, ele lê a hora e a posição que o **aplicativo de câmera do celular** gravou dentro da foto (se a câmera estiver marcando localização). Por isso o teste é sobre as permissões do celular.

**A. Permitir a câmera:** no passo 5, a câmera do celular abriu quando você tocou em "Tirar foto". Anote se pediu permissão na primeira vez.

**B. Negar a câmera:** nas configurações do celular, tire a permissão de câmera do navegador (ou do app instalado), volte e toque em "Tirar foto".
- **O que anotar:** o app **não tem tela própria** para câmera negada; quem responde é o celular ou o navegador. Anote o que aparecer e se o formulário perdeu o que você digitou. O app confere "Local" **antes** de abrir a câmera, para a foto não se perder.

**C. Localização marcada ou não na foto:**
1. Com a câmera marcando localização, tire uma foto num serviço "Serviço oculto" (com "Local" preenchido). Anote que aceitou.
2. Desligue a marcação de localização da câmera (nas configurações do celular), tire outra e anote se aceitou do mesmo jeito (o app não exige o GPS: a posição só fica guardada se a câmera a gravar).
3. O app **não mostra** latitude e longitude em nenhuma tela. O que se confere é o lado do cliente: no portal, a foto traz "Baixar foto (sem GPS)" e o texto de que as fotos exibidas e baixadas não contêm dados de localização. Se tiver um segundo e-mail como cliente de teste, baixe uma foto e abra no aplicativo de fotos do celular: **não deve mostrar localização**.
- **Se falhar, anote:** se a foto baixada pelo cliente mostrou localização (isso é grave: pare o piloto e avise).

## Fim do teste

- [ ] Todas as anotações de falha ficaram com aparelho, versão, passo, horário e texto exato.
- [ ] Você apagou os prints que tinham dado pessoal.
- [ ] Você escreveu, para cada aparelho, o que **funcionou** e o que **não funcionou**, em uma linha por passo. O roteiro do piloto só libera a instalação no celular depois que esse teste der certo num Android e num iPhone reais (`docs/guia/roteiro-piloto.md`).
