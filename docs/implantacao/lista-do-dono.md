# Lista do dono: o que só você pode fazer para publicar

Folha de duas páginas para quem **não programa**. Só o que você mesmo faz, na ordem em que cada coisa trava a seguinte. O
passo a passo completo está no [roteiro de implantação](roteiro.md); aqui há só o caminho e para onde olhar. Prazos e preços
mudam: **conferir na data**. Valores secretos (senhas, tokens, chaves) vão para um **gerenciador de senhas**, nunca para
conversa, e-mail ou print; nesta folha escreva só o **nome** do item e onde ele está guardado.

**Marcas:** ⚡ dá para começar hoje, em paralelo com as outras ⚡ · ⛔ espera o item citado.

## 1. Decisões (ninguém decide por você) ⚡

Sem elas, o app abre, mas mostra aviso genérico ou fica sem remetente. Pode decidir em conversa de 15 minutos.

- [ ] **E-mail para pedidos sobre dados pessoais.** Aparece no perfil, no aceite e no rodapé do portal do cliente. Tem de ser
  o mesmo da política de privacidade. Vira a variável `VITE_PRIVACY_CONTACT_EMAIL` (seção 2 do roteiro). Sem ele, o app mostra
  um texto neutro, o que não serve para cliente real.
- [ ] **Endereço do remetente** dos e-mails (ex.: `avisos@` + seu domínio). O login por e-mail só funciona com um
  remetente verificado num domínio seu (passo 7 do [deploy em um comando](roteiro.md#deploy-em-um-comando)).
- [ ] **Tamanho do piloto:** quantas obras e quantas pessoas. O [roteiro do piloto](../guia/roteiro-piloto.md) parte de 1
  administrador, 1 RT, 1 ou 2 colaboradores e 1 cliente de teste.
- [ ] **Quem dá suporte** durante o piloto, e quem atende o pedido de dados pessoais (pode ser a mesma pessoa).

## 2. Domínio, contas e e-mail (trava o deploy) ⚡

Faça nesta ordem, porque o domínio demora mais. Em cada item, guarde o que está em "Guardar" no gerenciador de senhas.

- [ ] **Domínio próprio** (ex.: `suaempresa.com.br`). O registro e a propagação levam um tempo que varia: comece por aqui.
  Sem domínio, o **site** funciona em `*.workers.dev`, mas o **e-mail de login** continua pedindo domínio. Guardar: o domínio.
- [ ] **Conta na Supabase** (o banco e o login). Criar o projeto na região `sa-east-1` e **anotar a senha do banco** nesse
  momento (se perder, dá para gerar outra em Settings > Database, e o que a usa precisa ser atualizado). Conferir na data se o plano permite `pg_cron` e `pg_net`: sem eles o script de deploy
  não serve. Guardar: código do projeto (20 letras; não é segredo), senha do banco e token da conta (secretos).
- [ ] **Conta na Cloudflare** (o site e os PDFs). Escolher o subdomínio `*.workers.dev` uma vez. Guardar: Account ID e
  subdomínio escolhido (não secretos) e o token dos PDFs, só Browser Rendering (secreto). Quem for publicar **neste computador** ainda faz `wrangler login`.
- [ ] **Provedor de e-mail com SMTP** (ex.: Resend, conferir na data): cadastrar o domínio, copiar para o DNS os registros que
  ele mostrar e esperar "verificado". Guardar: servidor e usuário do SMTP, e a senha dele (secreta).
- [ ] **Um ambiente por conta Cloudflare.** Homologação e produção na mesma conta publicam no mesmo site e um troca o banco do
  outro. Se for ter os dois, use uma conta Cloudflare para cada.

Por que trava: o script confere tudo isso **antes** de gravar qualquer coisa e para se faltar. Detalhes: [seção 0](roteiro.md#0-antes-de-começar).

## 3. Advogado e responsável técnico ⚡

Não trava o ensaio nem o deploy, mas **trava o primeiro cliente real**: termos, privacidade e DPA nascem como rascunho.

- [ ] Entregar ao advogado a folha [perguntas-advogado.md](perguntas-advogado.md) (perguntas 1 a 4 travam o início do piloto).
- [ ] Levar ao RT as perguntas da seção 4 da mesma folha (textos do PDF, modelo de FVS, quem valida).
- [ ] Depois da resposta, publicar os textos revisados no painel `/dev` (feito no item 5).

## 4. Ensaio e deploy ⛔ itens 1 e 2

Quem digita é você (ou quem publica, ao seu lado). Abra o **Git Bash** na pasta do projeto (no Windows, o menu Iniciar).
**Instalado no computador:** Git, Node na versão do projeto (22.19 ou mais nova) e o Docker Desktop aberto, que é só para o
ensaio e para o backup de um banco que já tem dados ([lista completa](roteiro.md#deploy-em-um-comando)).

1. **Ensaio no computador**, sem conta e sem risco, com o Docker aberto (a primeira vez precisa de internet e demora):
   `node scripts/deploy.mjs --ensaio`. Termina com o app aberto em `http://localhost:5173`. Se parar dizendo que o Supabase
   local já está no ar, nada foi gravado: confira de quem é antes de mexer.
2. **Preencher o arquivo `.env.deploy`** (só para o deploy de verdade; o ensaio não usa), o que mais trava: sem ele, `node scripts/deploy.mjs` para na hora. Copie o modelo
   com `cp .env.deploy.example .env.deploy`, abra com `notepad .env.deploy` e preencha **você mesmo, no seu computador**, com os
   valores guardados na seção 2 desta folha (nunca em conversa nem e-mail). O arquivo não vai para o git. Os nomes de cada campo e de onde
   copiar estão na tabela da [seção 0 do roteiro](roteiro.md#0-antes-de-começar).
3. **Deploy de verdade:** `node scripts/deploy.mjs`. O script primeiro **só confere** e, se algo falhar, nada mudou. Ele pede:

| A tela pede | Quando | O que significa |
|---|---|---|
| `TROCAR` (aparece primeiro, só às vezes) | o site publicado usa **outro** Supabase | é provável que seja homologação sobre produção: **pare** e use outra conta Cloudflare |
| Código do projeto Supabase (20 letras) | sempre | trava contra publicar no projeto errado; digite o código do **destino** |
| `BACKUP` | projeto que já tem migrações (também ao retomar) | só digite com o backup do banco feito (seção 5 do roteiro) |

4. **Se aparecer "PAROU no passo N":** leia as três linhas: o motivo, o que já tinha sido gravado e "rode de novo". Corrija o
   que ela diz e rode o mesmo comando outra vez: ele pode repetir sem estragar nada. Se não entender, mande a tela inteira (sem
   segredos) a quem mantém o código.
5. No fim, a tela lista **"Falta fazer à mão"**: é o próximo item.

## 5. Depois do deploy ⛔ item 4

- [ ] **Primeiro administrador da plataforma:** entrar no app com o seu e-mail e liberar o painel `/dev`; cadastrar o segundo
  fator **na mesma hora** ([depois do primeiro acesso](roteiro.md#depois-do-primeiro-acesso-administrador-da-plataforma-e-textos-legais) e
  [6b](roteiro.md#6b-segundo-fator-do-administrador-da-plataforma)).
- [ ] **Publicar os textos legais** revisados pelo advogado (item 3) antes de qualquer cliente real.
- [ ] **PDF de verdade:** o primeiro teste na Cloudflare ainda não foi feito fora do computador. Siga
  [PDF com a Cloudflare de verdade](roteiro.md#pdf-com-a-cloudflare-de-verdade).
- [ ] **Teste no celular, um Android e um iPhone reais**, seguindo o guia
  [teste-aparelho-real.md](../guia/teste-aparelho-real.md). Só depois disso o piloto instala o app nos aparelhos da equipe.
- [ ] **Checklist de fumaça** do [roteiro, seção 6](roteiro.md#6-checklist-de-fumaça-pós-deploy), com dados **DEMONSTRATIVO**.
- [ ] Combinar **backup externo das fotos** (decisão R15 em [perguntas-pendentes](../planejamento/perguntas-pendentes.md)).

Dúvida sobre qualquer item: o roteiro explica o porquê; se ele e esta folha divergirem, vale o roteiro e esta folha deve ser corrigida.
