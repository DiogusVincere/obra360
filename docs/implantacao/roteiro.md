# Roteiro de implantação (Supabase + frontend)

> **Quem vai publicar e não programa:** comece pela [lista do dono](lista-do-dono.md) (duas páginas, só o que você mesmo faz).

Data: 20/12/2026 · Base: `origin/main` em `ee6376f` (6 Edge Functions, 2 buckets; as migrações são as de `supabase/migrations`).

Preços, limites e planos de fornecedor (Supabase, Cloudflare): **conferir na data**. Este roteiro lista só nomes de
variáveis e segredos, nunca valores; os valores ficam no cofre do ambiente.

## Deploy em um comando

**Antes de começar, tenha à mão** (nomes de tela e prazos mudam: conferir na data; este roteiro foi conferido em
23/12/2026). O que costuma demorar vem primeiro:
1. **Domínio próprio** (ex.: `suaempresa.com.br`), se for mandar e-mail de login: o provedor de e-mail só envia de um
   domínio que você prove ser seu, copiando registros no DNS. Registro e propagação do DNS levam um tempo que varia:
   comece por aqui. O endereço `*.workers.dev` substitui **só o domínio do site**: o e-mail de login continua exigindo
   SMTP próprio (passo 7), e o script não segue sem ele; sem domínio, o login por e-mail fica sem remetente verificado.
2. **Conta na Supabase** (banco e login). 3. **Conta na Cloudflare** (site e PDFs).
4. **Provedor de e-mail com SMTP** (ex.: o Resend, que também serve para o SMTP do login): cadastre o domínio nele e
   espere ele mostrar "verificado". Preços e limites: conferir na data.

O script `scripts/deploy.mjs` primeiro só confere: o destino, o backup, a montagem do site, o acesso à Cloudflare, a
segurança do login, o domínio e a chave no Vault. Se algo falhar aí, nada mudou. Só depois grava: prepara o banco de
dados, aponta o login para o site, grava as chaves dos serviços, publica os serviços e o site e, no fim, confere se tudo
respondeu. Para no primeiro erro, dizendo o passo, o que fazer e o que já tinha gravado; corrigido o problema, é só rodar
de novo. Detalhes técnicos: seções 1 a 6.

**Um site, um banco.** O site é sempre o Worker `obra360-web` (nome fixo em `wrangler.jsonc`) e o build leva a chave pública do
Supabase de destino. Homologação e produção na **mesma conta Cloudflare** publicam no mesmo Worker: o último deploy troca o
banco do outro. Por isso, cada ambiente em **uma conta Cloudflare própria** (a gratuita basta; conferir na data) ou, para
homologar o app, o ensaio local abaixo. O script mostra o Worker e o site de destino antes de confirmar e, se o site já
publicado usa **outro** projeto Supabase, só segue se você digitar `TROCAR`.

**Onde digitar.** No Windows, abra o **Git Bash** (menu Iniciar, procurar "Git Bash") dentro da pasta do projeto, como no
resto deste roteiro. Se o script disser que não conseguiu ler a confirmação digitada, ou se nada acontecer depois de teclar
Enter na confirmação, feche com Ctrl+C e rode o mesmo comando no PowerShell.

**Precisa ter instalado:** Git, **Node 22.19 ou mais novo** (<https://nodejs.org>, versão LTS) e **Docker Desktop**
aberto (para o ensaio e para o backup de um banco que já tem dados). Baixe o código com `git clone https://github.com/DiogusVincere/obra360.git` e `cd obra360`: a pasta já
fica na `main`; confira com `git log -1 --oneline` que o commit é o último com ✓ verde no GitHub (Commits da `main`).
**Não use `git checkout` de um commit para este caminho:** o script só roda da `main` (esse `checkout` é só para o deploy
à mão, em "Pré-requisitos"). O script roda `npm ci` sozinho: no ensaio, na primeira vez; no deploy de verdade, sempre.

**Ensaio no computador** (sem conta, sem domínio, nada sai da máquina; a **primeira vez precisa de internet**, para baixar os
pacotes do `npm ci` e as imagens do Docker, e pode levar vários minutos; depois, o ensaio repete sem baixar de novo):
```bash
node scripts/deploy.mjs --ensaio
```
- Sobe o Supabase local, aplica as migrações e executa uma vez cada rotina agendada.
- Monta o site e confere se ele responde. No fim, abre o app em `http://localhost:5173`.
- O e-mail de login chega na caixa de teste local (Mailpit), cujo endereço o script mostra no fim.
- Ctrl+C para o app; `npx supabase stop` para o banco.
- Se o Supabase local já estiver no ar, o ensaio para sem gravar nada: pode ser de outra pasta ou pessoa. Para repetir o
  seu próprio ensaio com ele, rode com `--usar-supabase-no-ar`.
- O nome do projeto (`project_id`) e as portas do Supabase local ficam em `supabase/config.jsonc`, e o app usa a porta
  5173; dois ensaios ao mesmo tempo no mesmo computador exigem trocar esses valores numa das cópias.
- O Supabase local é só para ensaio: não serve de produção nem deve ser exposto na internet.

**Deploy de verdade** (projeto Supabase na nuvem + Cloudflare). Antes, uma vez, à mão:
1. Seção 0: revisão aprovada e LGPD. Criar as contas na Supabase e na Cloudflare.
2. **Projeto que já tem dados:** fazer primeiro o backup do banco (seção 5, com o Docker aberto). **Projeto novo:** criar
   o projeto Supabase (no painel, "New project": procure por nome, senha do banco e região; use `sa-east-1`, sem
   "Automatically expose new tables") e **anotar a senha do banco** dessa tela. Plano: ver "Conferir na data" (precisa
   permitir `pg_cron` e `pg_net`).
3. No painel da Supabase, em Database > Extensions, ligar `pg_cron`, `pg_net` e `supabase_vault`. Depois, no Vault, criar o
   segredo `obra360_service_key` com a chave secreta do projeto (Settings > API Keys, a que começa com `sb_secret_`;
   seção 4). O caminho exato do Vault muda no painel: procure por "Vault" (conferido na documentação em 23/12/2026, que
   só diz que o painel tem uma tela para ele). Deu certo se `obra360_service_key` aparece na lista de segredos. Isto
   vai à mão porque o script confere esse segredo antes de gravar qualquer coisa. O script não grava nem lê essa chave: confere que ela existe e roda uma vez a limpeza de PDFs vencidos pelo
   agendador, para provar que as funções a aceitam.
4. Em Authentication > Sign In / Providers > Email, deixar "Confirm email" e "Allow new users to sign up" ligadas, e a
   senha com no mínimo 8 caracteres, exigindo letras e números (seção 0, "Autenticação").
5. Na Cloudflare: em conta nova, abrir Workers & Pages uma vez e escolher o subdomínio `*.workers.dev` da conta ("Your
   subdomain" > Change; conferido em 23/12/2026; o nome do site é `obra360-web`, fixo; o
   deploy roda sem perguntas e pararia nessa escolha). Depois, uma vez neste computador: `npx wrangler@4.176.0 login`
   (abre o navegador). Não é preciso token de deploy. Anote o subdomínio escolhido: ele entra em `SITE_URL` (item 6).
6. Copiar o modelo e preencher (`cp .env.deploy.example .env.deploy`; abra com `notepad .env.deploy` e, ao salvar,
   em "Tipo" escolha "Todos os arquivos" para o nome não virar `.env.deploy.txt`). Os nomes das variáveis estão na tabela
   da seção 0, na ordem do modelo. O modelo diz o que é segredo e onde achar cada valor. O token dos PDFs é
   `PDF_CLOUDFLARE_API_TOKEN` no `.env.deploy` e vira `CLOUDFLARE_API_TOKEN` nas funções; não é o token de deploy. O `.env.deploy` fica só neste computador, e o git o ignora. Nunca o envie por e-mail, WhatsApp nem pasta
   compartilhada. Ele é a exceção ao "valores no cofre": vale para o deploy feito deste computador.
7. **E-mail de login.** O Supabase só manda o código de 8 dígitos por um SMTP seu, de um endereço de um domínio seu
   (ex.: `avisos@suaempresa.com.br`). (a) Sem domínio, registre um (registro.br ou a Cloudflare) e deixe o DNS na
   Cloudflare. (b) No provedor de e-mail, cadastre o domínio e copie na Cloudflare, em DNS, os registros que ele mostrar;
   espere "verificado". (c) Copie servidor, porta, usuário e senha do provedor. Em Authentication > Emails: SMTP próprio configurado e `supabase/templates/acesso.html` colado nos modelos **Magic
   link or OTP** e **Confirm sign up** (seção 0, "Autenticação"). O script para se faltar o SMTP próprio ou se um dos
   dois modelos não tiver o código de 8 dígitos; nunca mostra servidor, usuário, senha nem remetente do SMTP.
8. Rodar da **main**, atualizada (`git switch main` e `git pull`), sem arquivo alterado: o script para em outra branch,
   com a main atrás ou à frente da `origin/main`, ou com mudança não commitada.
```bash
node scripts/deploy.mjs            # pede o código do projeto para confirmar o destino
```
- **Projeto que já tem dados:** antes de gravar qualquer coisa, o script pede o **caminho de um arquivo de cópia do banco**
  (ex.: o `dados.sql` da seção 5, passo 3). O arquivo precisa existir, não estar vazio, ter sido gravado há **menos de 60
  minutos** e ficar **fora da pasta do projeto** (o repositório é público e a cópia tem dado pessoal). Passou de 60 minutos,
  faça outra cópia. Projeto novo e vazio não pede. **Retomada:** se um deploy parou depois das migrações, o projeto já tem
  migrações e o script pede o arquivo de novo; use uma cópia nova. Só se o terminal não deixar digitar, ponha o caminho em
  `DEPLOY_BACKUP_ARQUIVO` no `.env.deploy` e apague a linha depois.
- **Verificações do commit:** com o `gh` (GitHub CLI) instalado e logado, o script confere que todas as verificações do
  commit estão verdes no GitHub (espere o CI terminar depois do merge). Sem o `gh`, avisa e pede para digitar `VERDE`
  depois de você conferir na aba Actions.
- **Conferido antes de gravar, só lendo (nada é alterado sozinho):** o código do e-mail com 8 números e validade de 600 s
  (`mailer_otp_length` e `mailer_otp_exp`) e a API de dados expondo só o schema `public` (`db_schema`). Se divergir, o script
  para e diz onde mudar no painel: Authentication > Sign In / Providers > Email (tamanho e validade do código) e Settings >
  API > Exposed schemas (tirar `graphql_public` e qualquer outro).
- **Se a publicação parar no meio** (erro de rede, de migração, de função): corrija a causa e **rode de novo na hora**, o
  script completa o que faltou sem estragar o que já foi feito. Com projeto que já tem dados, faça uma cópia nova antes (60
  minutos). Não deixe o site pela metade por dias.
- **Monitor gratuito do site** (avisa quando sair do ar e evita perceber tarde a pausa do projeto gratuito da Supabase, que
  pausa por inatividade: conferir na data): crie conta gratuita num serviço como UptimeRobot ou Better Stack, adicione um
  monitor HTTP(S) de 5 em 5 minutos (ou o intervalo que o plano gratuito der) para `SITE_URL` e outro para
  `https://CODIGO_DO_PROJETO.supabase.co/auth/v1/health`, com aviso por e-mail. Se o segundo avisar, entre no painel da Supabase
  e retome o projeto. Não ponha chave nem token na URL do monitor.
- **Sem domínio próprio**, ponha em `SITE_URL` `https://obra360-web.SEUSUBDOMINIO.workers.dev`, em que `SEUSUBDOMINIO` é o
  que você escolheu no item 5 (Workers & Pages, "Your subdomain"); `obra360-web` é fixo. O Worker só aparece no painel
  depois do primeiro deploy, então não espere vê-lo lá antes. Com ele, o script calcula os endereços que os serviços e o login aceitam.
- **Com domínio próprio desde o começo, o primeiro deploy ainda é em `*.workers.dev`.** O domínio só se liga a um Worker que
  já existe, e o script para antes de gravar se o domínio ainda não responde pela Cloudflare. Ordem: (1) `SITE_URL` com o
  endereço `*.workers.dev`, rodar; (2) associar o domínio ao Worker no painel; (3) trocar `SITE_URL` pelo domínio e
  rodar de novo.
- **Para trocar pelo domínio**, ligue-o antes ao site no painel da Cloudflare (Workers & Pages > obra360-web > Domains &
  Routes); o script não faz essa ligação. Depois troque `SITE_URL` e rode de novo. Por fim, tire o endereço antigo em
  Supabase > Authentication > URL Configuration > Redirect URLs.
- **Tirar o Resend do `.env.deploy` não desliga o e-mail** já configurado: o script avisa, e o desligamento é o da seção 4b,
  "Desligar e religar".

**Depois, à mão** (o script repete esta lista no fim):
- conferir o histórico de migrações: `npx supabase migration list --remote=CODIGO_DO_PROJETO` mostra cada versão nas duas colunas;
- o DNS do e-mail e o SMTP já foram feitos no item 7 (o script conferiu SMTP e modelos);
- backup externo das fotos (seção 0) e, toda semana, a consulta de limpeza dos ZIPs (seção 4);
- ligar o e-mail "nova atualização" (seção 4b, passo 8), se for usar;
- cadastrar o administrador da plataforma (seção 0, "Depois do primeiro acesso") e ativar o segundo fator (seção 6b);
- publicar em `/dev` os textos revisados de Termos, Privacidade e DPA antes de liberar para clientes reais;
- fazer os testes básicos no site publicado (seção 6).

As seções abaixo explicam cada passo e servem para fazer à mão ou investigar um erro.

## 0. Antes de começar

**Onde digitar.** Todo bloco `bash` roda no **Git Bash** (vem com o Git; abrir pelo menu Iniciar, procurando "Git Bash"),
dentro da pasta do projeto. Não usar PowerShell nem Prompt de Comando. Todo bloco `sql` roda no **SQL Editor** do painel da
Supabase (menu **SQL Editor** do projeto): colar e clicar em **Run**.

**De onde copiar cada valor** (nomes de tela conferidos na documentação em 18/12/2026; podem mudar):

| Valor | Nome no `.env.deploy` | Onde copiar | Segredo? | Onde se usa |
|---|---|---|---|---|
| Commit aprovado (`a1b2c3d`) | - | GitHub > repositório > **Commits** da `main`: o mais recente com o ✓ verde | não | baixar o código |
| Id do projeto (`SEUPROJETO`) e URL | `SUPABASE_PROJECT_REF` | Supabase > **Connect** (a URL é `https://SEUPROJETO.supabase.co`) | não | comandos, SQL e build |
| Token da conta Supabase (só para o script de deploy) | `SUPABASE_ACCESS_TOKEN` | ícone da conta (fora do projeto) > Account > **Access Tokens** > Generate new token | **sim** | `.env.deploy` |
| Senha do banco | `SUPABASE_DB_PASSWORD` | definida ao criar o projeto; para trocar, Settings > **Database** | **sim** | `.env.deploy` e backup |
| Chave pública (`sb_publishable_...`) | `VITE_SUPABASE_ANON_KEY` | Supabase > **Connect**, ou Settings > API Keys | não | build do site |
| Chave de servidor (`sb_secret_...`) | - (fica só no Vault, nunca no `.env.deploy`) | Supabase > Settings > API Keys | **sim** | só no Vault (seção 4) |
| Id da conta Cloudflare | `CLOUDFLARE_ACCOUNT_ID` | Cloudflare > **Workers & Pages** > Account Details > Account ID | não | segredos do PDF |
| Token da Cloudflare | `PDF_CLOUDFLARE_API_TOKEN` | Cloudflare > My Profile > API Tokens > Create Token > personalizado, só **Account > Browser Rendering > Edit** (pode aparecer como "Browser Run") | **sim** | segredos do PDF |
| Chave do Resend (só se ligar avisos) | `RESEND_API_KEY` | resend.com > API Keys, permissão **Sending access** | **sim** | segredos do e-mail |

Segredo não vai em conversa, e-mail, print nem no repositório.

### Ordem de execução
As seções abaixo são referência por assunto. Para implantar, siga esta ordem, porque buckets, tabelas, funções de
banco e agendamentos dependem das migrações:
1. Pré-requisitos e LGPD (esta seção). Antes de gravar qualquer coisa, conferir, só lendo, o que o script confere
   primeiro: o backup (seção 5), que o site monta (seção 5b), a autenticação (esta seção) e a chave no Vault (seção 4).
   Assim um erro achado aí não deixa o banco mudado com o site antigo no ar.
2. Extensões do banco (seção 4, primeiro passo).
3. Migrações (seção 5).
4. Conferência dos buckets (seção 3).
5. Autenticação (esta seção).
6. Segredos (seção 2).
7. Edge Functions (seção 1).
8. Agendamentos (seção 4).
9. Frontend (seção 5b).
10. Administrador da plataforma, segundo fator e textos legais (abaixo, "Depois do primeiro acesso"; seção 6b).
11. Checklist (seção 6).

A **primeira publicação** do app tem de incluir a US-22 (serviços da EAP e fotos no RDO, já na main): uma aba de uma versão
anterior não envia nem mostra essas listas e pode fechar o RDO sem que a pessoa as veja.

### Pré-requisitos
- **Terminal:** o Git Bash (seção 0). Depois do `cd obra360` abaixo, todo comando deste roteiro roda dentro dessa pasta.
- Git e **Node 22.19 ou mais novo** (exigência do `wrangler@4.176.0`) instalados; conta na Supabase e na Cloudflare. A Supabase CLI é a do projeto: chamar sempre com
  `npx supabase`, depois do `npm ci` abaixo (não usar outra versão instalada na máquina). Conferir com `git --version` e
  `node --version` (`v22.19` ou maior).
- **Docker** em execução, se for preciso fazer dump do banco (`npx supabase db dump --remote`, seção 5).
- **Obter a revisão aprovada** (a que foi revisada e passou no CI), não a ponta de um branch qualquer. `a1b2c3d` abaixo é
  só um exemplo: usar o identificador do commit aprovado. Ele fica no GitHub: repositório > **Commits** da `main`, o
  mais recente com o ✓ verde (ou o que quem revisou indicar). Copiar os 7 primeiros caracteres.
  ```bash
  git clone https://github.com/DiogusVincere/obra360.git
  cd obra360
  git checkout a1b2c3d
  ls supabase/migrations | tail -3   # a revisão tem de trazer as migrações mais novas já aprovadas
  npm ci
  ```
- `npx supabase login` e `npx supabase link --project-ref SEUPROJETO` (trocar `SEUPROJETO` pelo id do projeto, aqui e nos demais
  exemplos). Quem usa o script de deploy pula estes dois: ele liga e confirma o projeto sozinho.
- `npx wrangler@4.176.0 login` (abre o navegador). Publicando deste computador, usar só o login: token digitado no
  terminal fica no histórico, e token em arquivo pode ir parar no repositório. O token de deploy é só para o CI (seção 5b).
- **Antes de todo comando que altera o ambiente** (`npx supabase db push --remote`, `npx supabase functions deploy`, `npx supabase
  functions delete`, `npx supabase secrets set` e `npx supabase secrets unset`):
  - conferir o projeto ligado com `npx supabase projects list`; o ligado aparece marcado;
  - se o marcado for o errado, trocar com `npx supabase link --project-ref CODIGO_CERTO` e conferir de novo;
  - confirmar se é homologação ou produção.

### Depois do primeiro acesso: administrador da plataforma e textos legais
1. **Antes:** conferir que `/auth/callback` responde na URL publicada (seção 5b, item 4). Depois, entrar uma vez no app, pelo
   link de acesso, com o e-mail de quem responde pela plataforma, **pedindo e abrindo o link no mesmo navegador** (o link só
   vale onde foi pedido).
2. No SQL Editor, liberar o painel `/dev` para esse usuário (ADR-0009):
   ```sql
   insert into app.platform_admins (profile_id, note)
   select id, 'responsável pela plataforma' from auth.users where email = 'seu-email@exemplo.com';
   ```
   Conferir: `select count(*) from app.platform_admins;` mostra 1 e a tela `/dev` abre, pedindo o segundo fator. Se mostrar 0,
   o e-mail ainda não entrou no app.
   Voltar atrás: `delete from app.platform_admins where profile_id = (select id from auth.users where email = '...');`
3. **Cadastrar o segundo fator na mesma hora:** abrir `/dev` e seguir a seção 6b. Sem ele o painel não mostra nada.
4. **Termos, privacidade e DPA nascem como rascunho** (versão `0.1-rascunho`, criada pela migração `m01_rpcs`). Antes de
   qualquer cliente real, publicar em `/dev` os textos revisados pelo advogado. Versão publicada não se apaga: corrige-se
   publicando outra.

### LGPD (validar com o advogado)
- **Região do projeto Supabase:** preferir São Paulo (`sa-east-1`), para manter os dados no Brasil. A região é escolhida
  na criação do projeto; mudar depois exige migrar o projeto. Regiões disponíveis e preço: conferir na data.
- **Contratos com suboperadores:**
  - aceitar ou assinar o DPA (acordo de tratamento de dados) da Supabase e o da Cloudflare;
  - guardar uma cópia datada de cada um;
  - como cada fornecedor formaliza o DPA: conferir na data.
- **Transferência internacional:** a Cloudflare (hospedagem do frontend e Browser Rendering, que recebe o conteúdo do
  RDO e do relatório para gerar o PDF) pode processar dados fora do Brasil. A base legal da transferência (LGPD, art. 33)
  é tema para o advogado.
- **Dumps e backups locais têm dado pessoal:**
  - guardar só em disco criptografado, fora do repositório e de pastas sincronizadas sem controle de acesso;
  - apagar quando não forem mais necessários;
  - nunca anexar a issue, PR ou conversa.

### Autenticação (painel da Supabase, Authentication)
- **URL Configuration:**
  - `Site URL` = origem do frontend (ex.: `https://app.exemplo.com.br`);
  - em `Redirect URLs`, incluir `https://app.exemplo.com.br/auth/callback`;
  - sem isso, os links de login e de convite apontam para `localhost`.
- **Confirmação de e-mail LIGADA (obrigatório):** em Sign In / Providers > Email, a opção **Confirm email** fica ligada.
  Criar empresa e aceitar convite confiam em `auth.users.email_confirmed_at`; desligada, a Supabase marca qualquer
  e-mail como confirmado sem a pessoa provar que é dona, e o e-mail do convite deixa de proteger o convite (documentação
  da Supabase, "General configuration", <https://supabase.com/docs/guides/auth/general-configuration>, consultada em
  18/12/2026). Deixar **Allow new users to sign up** ligada: é como a pessoa convidada entra pela primeira vez.
- **Senha:** o app não usa senha, só o link por e-mail. Mas o provedor de e-mail, que envia o link, também aceita
  cadastro por senha pela API, e a documentação consultada não mostra uma opção só para desligar a senha (desligar o
  provedor **Email** derruba o link). Por isso, no mesmo provedor, pôr o tamanho mínimo de senha em **8 ou mais** e exigir
  letras e números ("Password security", <https://supabase.com/docs/guides/auth/password-security>, consultada em
  18/12/2026; nomes na tela: conferir na data).
- **Não enviar a configuração local para produção:** não rodar `npx supabase config push`. O `supabase/config.jsonc` é do
  ambiente local e tem `enable_confirmations = false` e `minimum_password_length = 6`.
- **O convite não é enviado por e-mail pelo sistema:** a tela de membros gera um link, que o administrador copia e envia
  à mão (mensagem ou e-mail dele).
- **SMTP** (o servidor que envia os e-mails) **próprio:** o provedor escolhido dá endereço, porta, usuário e senha. Ele
  também pede registros no **DNS do domínio** (Cloudflare > o domínio > DNS > Records): **SPF** diz quem pode enviar pelo
  domínio, **DKIM** assina a mensagem, **DMARC** diz o que fazer quando a conferência falha. Configurar em Authentication > Emails. O envio padrão da Supabase tem limite baixo e não serve para
  produção (limite: conferir na data).
- **Emails com link e código (#116):** no iPhone o link abre no Safari, e não no app instalado; por isso o e-mail leva
  também um código. Depois do SMTP próprio, em Authentication > Emails, primeiro copiar o texto atual dos dois
  modelos para um arquivo fora da pasta do projeto (é o que permite voltar atrás). Depois, colar o conteúdo de
  `supabase/templates/acesso.html` (da revisão aprovada) nos modelos **Magic link or OTP** e **Confirm sign up**, os dois
  com o assunto **Seu acesso**. Sem isso, o campo do código aparece na tela, mas o e-mail não traz o código. Colar **antes de avisar os usuários** sobre o código.
  - No plano gratuito, projeto criado a partir de 03/06/2026 **não edita os modelos** enquanto usar o envio embutido:
    precisa de SMTP próprio, do Send Email Hook ou de plano pago (documentação da Supabase, "Email templates",
    <https://supabase.com/docs/guides/auth/auth-email-templates>, consultada em 18/12/2026; conferir na data).
  - Conferir também que o provedor de e-mail está com o **rastreamento de links desligado**: ele reescreve o link e o
    quebra (mesma fonte).
  - Voltar atrás: colar de volta nos dois modelos o texto copiado antes.
- **Código de acesso por e-mail:** 8 números, validade de **10 minutos**, que vale também para o **link** do e-mail (o texto do
  e-mail e da tela diz isso). Em Sign In / Providers > Email: **Email OTP Length** = 8 e **Email OTP Expiration** = 600 segundos.
  O deploy confere os dois valores e para se divergirem. Quem abre o e-mail depois de 10 minutos pede outro.
- **API de dados:** em Settings > API > Exposed schemas, só `public` (sem `graphql_public`). O deploy confere e para se houver outro.
- Usando primeiro a origem temporária (`*.workers.dev`), cadastrar a origem temporária e trocá-la quando o domínio
  próprio entrar.

### Termos usados
- **Commit:** uma versão salva do código, com um identificador (ex.: `a1b2c3d`).
- **main:** a linha principal do código no GitHub; só ela é publicada.
- **CI:** os testes automáticos do GitHub. O ✓ verde no commit diz que passaram.
- **CORS:** a regra que diz de qual site o navegador pode chamar as funções.
- **403:** resposta "acesso recusado". Às vezes é o resultado esperado (o roteiro diz quando).
- **503:** resposta "serviço indisponível". Nas funções, quase sempre falta a origem do site (seção 2).
- **service_role:** a chave de servidor do projeto. Dá acesso total: nunca vai no site nem em conversa.
- **JWT:** token assinado que identifica a sessão.
- **Gateway:** a porta de entrada das Edge Functions.
- **CSP:** lista de origens que o navegador aceita carregar.
- **HSTS:** obriga o navegador a usar HTTPS no domínio.
- **PITR:** restauração do banco num instante escolhido.
- **pgTAP:** testes do banco.
- **LCP:** tempo até o maior elemento da tela aparecer.
- **EXIF:** metadados da foto, inclusive a localização.

## 1. Edge Functions

O `verify_jwt` de cada função está em `supabase/config.jsonc` e é **falso em todas**: o gateway só entende as chaves antigas
(JWT). Quem autoriza é o código de cada função (`supabase/functions/_shared/server-key.ts` e a sessão do usuário). Vale para
as chaves antigas (`anon`, `service_role`, descontinuadas no começo de 2027) e para as novas (`sb_publishable_*`,
`sb_secret_*`), que funcionam juntas [FATO: documentação da Supabase, "Migrating to publishable and secret API keys",
consultada em 18/12/2026].

| Função | verify_jwt | Quem chama e como é autorizado |
|---|---|---|
| `project-pdf` | false | navegador (sessão do usuário); `?action=cleanup`: agendador (chave de servidor) |
| `project-photo` | false | navegador (sessão do usuário); `?action=cleanup`: agendador (chave de servidor) |
| `rdo-pdf` | false | navegador (sessão do usuário) |
| `report-pdf` | false | navegador (sessão); `shared`: qualquer pessoa com o link (token de 64 caracteres, validade e limite no banco) |
| `data-export` | false | navegador (sessão de admin); `continue` (a própria função) e `cleanup` (agendador): chave de servidor |
| `email-dispatch` | false | só o agendador (chave de servidor); sem CORS, o navegador nunca chama (US-18, ADR-0015 proposto) |

**Chave de servidor nas chamadas de agendador:**
- chave nova (`sb_secret_*`): cabeçalho `apikey`;
- chave antiga (`service_role`, começa com `eyJ`): cabeçalho `Authorization: Bearer`;
- uma no lugar da outra é recusada (403).

Publicação (o comando completo, com a flag, funciona mesmo se o arquivo de configuração não for lido):

```bash
npx supabase functions deploy project-pdf --no-verify-jwt
npx supabase functions deploy project-photo --no-verify-jwt
npx supabase functions deploy rdo-pdf --no-verify-jwt
npx supabase functions deploy report-pdf --no-verify-jwt
npx supabase functions deploy data-export --no-verify-jwt
npx supabase functions deploy email-dispatch --no-verify-jwt   # US-18: pode ser publicada antes do domínio; sem segredos, não envia
```

Conferir: `npx supabase functions list` mostra as seis. Sem chave nenhuma,
`curl -i -X POST https://SEUPROJETO.supabase.co/functions/v1/email-dispatch` responde 403. Aqui o 403 é o resultado certo:
a função recusa quem não tem a chave.

**PERF-03 (#34): publicar a Edge Function `project-photo` junto com o front.** O portal passa a pedir as
capas pelo modo `{ covers: true }` da função. Front novo com a função antiga não quebra a tela: o pedido de capas falha,
e cada miniatura cai no pedido normal. Mas aí o ganho de LCP some. Publicar a função antes, ou no mesmo deploy do front.

## 2. Variáveis e segredos por função

`SUPABASE_URL`, as chaves antigas (`SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) e as novas (`SUPABASE_PUBLISHABLE_KEYS`,
`SUPABASE_SECRET_KEYS`, em JSON por nome; o sistema usa a `default` e, sem ela, outra do mesmo JSON) são injetadas pela plataforma em todas as funções.
`service_role` nunca vai para o frontend.

| Função | Segredos a configurar (`npx supabase secrets set`) |
|---|---|
| `project-pdf` | `PROJECT_PDF_ALLOWED_ORIGIN` |
| `project-photo` | `PROJECT_PHOTO_ALLOWED_ORIGIN` |
| `rdo-pdf` | `APP_NAME` (nome do produto no PDF), `PROJECT_PDF_ALLOWED_ORIGIN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |
| `report-pdf` | `PROJECT_PDF_ALLOWED_ORIGIN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |
| `data-export` | `DATA_EXPORT_ALLOWED_ORIGIN`; opcional `DATA_EXPORT_MAX_PART_MB` (inteiro de 1 a 90; sem ele, 45, que cabe no plano gratuito). Precisa ficar abaixo do limite global de upload do projeto (plano gratuito: 50 MB, conferir na data). Preenchido no `.env.deploy`, o script de deploy valida e grava |
| `email-dispatch` | `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_APP_URL`, `EMAIL_APP_NAME` (seção 4b). Local: `EMAIL_PROVIDER=smtp` e `EMAIL_SMTP_URL` no lugar da chave |

Exemplo (valores fictícios; cada comando grava no projeto ligado):

```bash
npx supabase secrets set PROJECT_PDF_ALLOWED_ORIGIN=https://app.exemplo.com.br
npx supabase secrets set PROJECT_PHOTO_ALLOWED_ORIGIN=https://app.exemplo.com.br
npx supabase secrets set DATA_EXPORT_ALLOWED_ORIGIN=https://app.exemplo.com.br
npx supabase secrets set APP_NAME=Obra360
npx supabase secrets list   # deu certo se os nomes aparecem (os valores não são mostrados)
```

O token não deve ir na linha de comando, porque fica no histórico do terminal. Usar um arquivo **fora da pasta do projeto**. No Git Bash, dentro da pasta do projeto:
```bash
notepad ../segredos.env      # abre o Bloco de Notas; aceitar criar, colar as linhas abaixo, salvar e fechar
npx supabase secrets set --env-file ../segredos.env
npx supabase secrets list    # deu certo se os nomes do arquivo aparecem
rm ../segredos.env           # só depois de conferir
```
Formato do arquivo (valores fictícios):
```
CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef
CLOUDFLARE_API_TOKEN=token-ficticio-so-browser-rendering
```

- `*_ALLOWED_ORIGIN`:
  - É a origem exata do frontend, por exemplo `https://app.exemplo.com.br`, sem barra no fim. Sem ela, a função
    responde 503 ao navegador.
  - Testando antes do domínio próprio, usar a origem temporária (`https://obra360-web.suaconta.workers.dev`; `obra360-web` é o nome em `wrangler.jsonc`, e o `suaconta` aparece no painel da Cloudflare antes do primeiro deploy). Ao virar o DNS,
    trocar **todas** as origens para o domínio próprio, senão todas as funções respondem 503.
- `rdo-pdf` e `report-pdf` usam `PROJECT_PDF_ALLOWED_ORIGIN` de propósito: as duas geram PDF para a mesma origem do
  frontend.
- `CLOUDFLARE_API_TOKEN` (segredo das funções):
  - token com permissão **só de Browser Rendering** na conta (ADR-0006);
  - **não é o token de deploy da seção 5b**: são dois tokens diferentes, com o mesmo nome em lugares diferentes;
  - nunca criar um token único com as duas permissões;
  - plano, cota e preço do Browser Rendering: conferir na data.

Frontend (build):
- `VITE_SUPABASE_URL`;
- `VITE_SUPABASE_ANON_KEY` (chave pública);
- `VITE_APP_NAME` (o nome do produto é configuração, por risco de marca);
- `VITE_PRIVACY_CONTACT_EMAIL`: e-mail do canal do titular LGPD (US-33), exibido no aceite dos termos, no perfil e no
  rodapé do portal. Sem valor, as telas dizem que o e-mail ainda não foi divulgado. **Definir antes do uso com cliente
  real** (pendência R12). Deve ser o mesmo e-mail que consta na política de privacidade publicada.

**Toda variável `VITE_*` é pública:** vai em texto aberto no JavaScript que o navegador baixa. Nunca pôr segredo nelas,
nem a service key, nem token da Cloudflare.

## 3. Buckets

Criados pelas migrações; todos privados, sem política em `storage.objects` para `anon`/`authenticated`. Todo acesso
passa pelas funções (service role), depois da checagem de permissão no banco, com URL assinada curta.

| Bucket | Origem | Tipos | Tamanho máx. | Observações |
|---|---|---|---|---|
| `org-files` | main | `application/pdf`, `image/jpeg`, `image/webp` | 15 MB | Documentos, fotos (display, miniatura, original) e PDFs de RDO/relatório. Trigger `protect_photo_objects` impede apagar ou trocar objeto de foto registrada (evidência, ADR-0004). |
| `org-exports` | main | `application/zip` | 100 MB | Partes do ZIP da exportação; links de 120 s; arquivos removidos depois de 24 h pela limpeza agendada (seção 4). |

Conferir depois das migrações, no SQL Editor: `select id, public, file_size_limit, allowed_mime_types from storage.buckets;`.
Resultado esperado: as linhas `org-files` e `org-exports`, todas com `public = false`. O limite global de upload do projeto precisa ser maior que a parte da exportação (padrão 45 MB; plano gratuito: 50 MB)
(conferir na data no painel e no plano). Se o limite for menor que isso, preencha `DATA_EXPORT_MAX_PART_MB` no `.env.deploy`
abaixo do limite global (tabela da seção 2) e rode o deploy; sem ele, uma exportação grande falha ao enviar a parte.

## 4. Agendamentos

A migração `m03_eap_progresso` tenta criar o snapshot semanal com `pg_cron` e segue com aviso se a extensão não
existir. **Conferir na data se o plano do projeto tem `pg_cron` e `pg_net`.** Faltando **qualquer um dos dois**:
- todas as chamadas HTTP agendadas (limpeza de PDFs, de fotos e dos ZIPs de exportação, e o envio de e-mail) precisam de
  um agendador externo, com a mesma URL, o mesmo cabeçalho e o mesmo corpo dos blocos abaixo. **Esse caminho não passa
  pelo script de deploy**, que exige `pg_cron`, `pg_net` e Vault e para sem eles: com um plano sem as extensões, siga as
  seções à mão (1 a 6) e o agendador externo;
- o **snapshot semanal de progresso** (base do relatório semanal) **não tem alternativa HTTP**: exige `pg_cron` ou um SQL
  agendado fora do banco, com conexão direta, que rode `select app.take_weekly_progress_snapshots();` toda semana.

**Primeiro passo, antes das migrações:** em Database > Extensions, habilitar `pg_cron`, `pg_net` e `supabase_vault`
(Vault). Sem elas, as migrações seguem com aviso e os comandos abaixo falham. Deu certo se esta consulta traz três linhas:
`select extname from pg_extension where extname in ('pg_cron', 'pg_net', 'supabase_vault');`

**Quais agendamentos ligar:** os quatro desta seção (snapshot semanal e limpezas de PDFs, de fotos e dos ZIPs). O do e-mail
(seção 4b) só se os avisos forem ligados.

Conferir antes e depois: `select jobname, schedule, command from cron.job;` (no fim, deu certo se os quatro aparecem). Sem
`pg_cron` ou `pg_net`, não há essa tabela ou não há chamada: conferir no agendador externo, pelo código HTTP (200) e pelo
registro de cada execução.

**A service key no Vault:**
- **De onde tirar:** painel do projeto, Project Settings > API Keys. Preferir a secret key nova
  (`sb_secret_*`, nome `default`); a `service_role` antiga também funciona até ser descontinuada, mudando o cabeçalho (ver
  abaixo).
- **Como guardar:** pela tela do Vault (Integrations > Vault, ou Database > Vault; conferir na data), criando o segredo
  `obra360_service_key`. Assim a chave não passa pelo SQL Editor nem fica no histórico de queries.
  - Usar só a tela do Vault: o SQL Editor pode guardar a chave no histórico. Se ela for colada em SQL, trocar a chave.
  - Nunca colar a chave em arquivo do repositório, issue ou conversa.
- **Rotação** (chave exposta ou troca periódica), nesta ordem, para nada parar:
  1. No painel, criar uma **segunda** secret key com outro nome (as funções aceitam qualquer secret key do projeto).
  2. Trocar o valor de `obra360_service_key` na tela do Vault.
  3. Se houver agendador externo, trocar também o segredo dele.
  4. Conferir que as limpezas seguintes respondem 200 (`net._http_response`; e o log do agendador externo, se houver).
  5. Só então apagar a chave antiga. Ensaiar antes em homologação.
  - Com a chave legada, a troca passa pelo segredo JWT do projeto, que também troca a chave anon. Nesse caso é
    preciso refazer o build do frontend (seção 5b). Conferir na data.
- **Troca da chave antiga pela nova:** atualizar o segredo do Vault (e o do agendador externo, se houver) e, na mesma hora, recriar os jobs com o cabeçalho
  `apikey` (o `cron.schedule` com o mesmo nome substitui o job).

**Como usar os blocos abaixo:**
- os comandos estão comentados com `--`;
- tirar o `--` só das linhas do job que vai ser criado e rodar no SQL Editor;
- trocar `SEUPROJETO` pelo id do projeto;
- o snapshot semanal só precisa ser criado se `cron.job` ainda não tiver `obra360-weekly-progress-snapshots`, porque a
  migração `m03_eap_progresso` já o cria quando o `pg_cron` existe.

Os blocos usam a chave nova (cabeçalho `apikey`). Com a chave antiga, trocar, em cada job,
`jsonb_build_object('apikey', (select ...))` por `jsonb_build_object('Authorization', 'Bearer ' || (select ...))`.

```sql
-- Snapshot semanal de progresso (main): domingo 23h em America/Sao_Paulo = segunda 02h UTC.
-- select cron.schedule('obra360-weekly-progress-snapshots', '0 2 * * 1',
--   'select app.take_weekly_progress_snapshots()');

-- As limpezas chamam as funções com a service key, lida do Vault (segredo obra360_service_key), nunca do texto do job.

-- Limpeza de PDFs com envio não concluído (main), diária às 03h UTC.
-- select cron.schedule('obra360-cleanup-project-pdf', '0 3 * * *', $$
--   select net.http_post(
--     url := 'https://SEUPROJETO.supabase.co/functions/v1/project-pdf?action=cleanup',
--     headers := jsonb_build_object('apikey',
--       (select decrypted_secret from vault.decrypted_secrets where name = 'obra360_service_key')),
--     body := '{}'::jsonb,
--     timeout_milliseconds := 120000)
-- $$);

-- Limpeza de fotos com envio não concluído há 7 dias (main), diária às 03h10 UTC.
-- select cron.schedule('obra360-cleanup-project-photo', '10 3 * * *', $$
--   select net.http_post(
--     url := 'https://SEUPROJETO.supabase.co/functions/v1/project-photo?action=cleanup',
--     headers := jsonb_build_object('apikey',
--       (select decrypted_secret from vault.decrypted_secrets where name = 'obra360_service_key')),
--     body := '{}'::jsonb,
--     timeout_milliseconds := 120000)
-- $$);

-- ZIPs de exportação vencidos (obrigatória): 12 tentativas por dia, a cada 15 min das 03h às 05h45 UTC.
-- select cron.schedule('obra360-cleanup-data-export', '*/15 3-5 * * *', $$
--   select net.http_post(
--     url := 'https://SEUPROJETO.supabase.co/functions/v1/data-export',
--     headers := jsonb_build_object('apikey',
--       (select decrypted_secret from vault.decrypted_secrets where name = 'obra360_service_key'),
--       'Content-Type', 'application/json'),
--     body := '{"action":"cleanup"}'::jsonb,
--     timeout_milliseconds := 60000)
-- $$);
```

**Limpeza dos ZIPs vencidos (obrigatória):**
- **Como funciona:** o job acima não apaga nada sozinho; ele chama a função `data-export`, que apaga pela API do Storage até
  20 exportações por chamada. A chave vem do Vault; não há segredo novo nem nada no repositório.
- **Repetição:** não é preciso reagir à resposta. Um item que falhou só volta a ser tentado depois de 10 minutos, e as
  execuções de 15 em 15 minutos o pegam. 200 = nada pendente naquele lote; 502 tem dois sentidos, e a resposta (`content`
  em `net._http_response`) diz qual: `{"cleared":N,"pending":M}` com `pending` maior que 0 = sobrou item para a próxima
  execução (esperado); `{"message":"Falha na limpeza"}` (ou "Falha ao listar envios expirados") = falha de verdade: veja
  os logs da função. Um 502 sem JSON (página de erro) é do gateway; repita em instantes.
- **Tempo limite:** o padrão do `net.http_post` é 2.000 ms, curto para apagar arquivos; por isso
  `timeout_milliseconds := 60000` (assinatura e padrão: documentação da Supabase, "pg_net: Async Networking",
  <https://supabase.com/docs/guides/database/extensions/pg_net>, consultada em 18/12/2026; conferir na data).
- **Não há alerta automático.** As respostas em `net._http_response` ficam só 6 horas (mesma fonte). **Toda semana**, rodar
  no SQL Editor; o resultado tem de vir vazio (linha `running` ou `requested` de hoje: a limpeza da noite a fecha; conferir de
  novo no dia seguinte):
  ```sql
  select id, organization_id, status, expires_at, finished_at from public.data_exports
  where files_removed_at is null
    and ((status = 'ready' and expires_at < now() - interval '48 hours')
      or (status in ('failed', 'expired') and coalesce(finished_at, created_at) < now() - interval '48 hours')
      or (status = 'running' and lease_until < now() - interval '10 minutes')
      or (status = 'requested' and created_at < now() - interval '10 minutes'));
  ```
  Se vier linha: ver `select status, return_message, start_time from cron.job_run_details where jobid = (select jobid
  from cron.job where jobname = 'obra360-cleanup-data-export') order by start_time desc limit 12;` e o log da função no
  painel. Projeto pausado ou sem `pg_cron` não roda nada.
- **Desligar:** `select cron.unschedule('obra360-cleanup-data-export');`
- **Sem `pg_cron` ou sem `pg_net`:** um agendador externo, uma vez por dia:
  `curl -fsS -X POST "$SUPABASE_URL/functions/v1/data-export" -H "apikey: $SUPABASE_SECRET_KEY" -H "Content-Type: application/json" -d '{"action":"cleanup"}'`
  (com a chave antiga: `-H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"` no lugar do `apikey`); com 502, repetir
  depois de 10 minutos. A chave fica só no segredo do agendador, nunca no repositório.
- **Sem agendamento nenhum:** um ZIP vencido de empresa que nunca mais gera links fica no bucket. Mesmo assim, nenhum link
  novo é assinado depois do vencimento.

- As limpezas de PDFs e de fotos tratam até 200 envios por vez e também levam `timeout_milliseconds` (o padrão de 2.000 ms
  não basta). Se a chamada for cortada, o que ficou volta a ser tentado depois de 15 minutos, na execução seguinte.
- RDO em PDF: as tentativas antigas (`app.daily_report_pdf_attempts`) são apagadas dentro de cada
  preparação; não há agendamento.
- Relatórios: nada a agendar. A reserva de geração (`app.report_pdf_leases`) é uma linha por relatório, vence em 2 minutos e sai
  ao terminar ou falhar. O link vencido ou revogado continua registrado, mas não abre.
- Desligar um job: `select cron.unschedule('obra360-cleanup-project-pdf');`

## 4b. E-mail "nova atualização" (US-18, ADR-0015 **proposto**) — desligado até o domínio existir

**Não ligar antes** de o usuário aceitar o ADR-0015 (decisões listadas no PR da US-18) e de existir o domínio de envio (R12).
Desligado, o recurso não envia e não quebra nada, mesmo publicado.

**Padrão adotado [HIPÓTESE R13, sem resposta]:** um e-mail por atualização publicada, só para clientes ativos vinculados à
obra (obra e empresa ativas), remetente pelo nome do produto (`EMAIL_APP_NAME`). O corpo tem só o nome do produto, o nome
da obra e o link `<EMAIL_APP_URL>/portal/obras/<obra>`, que exige login.

Os comandos `npx supabase ...` rodam no terminal, na pasta do projeto, depois de `npx supabase login` e `npx supabase link` (seção 0).
"SQL Editor" é a tela do painel da Supabase. Seguir os passos em ordem.

### Passo 1. Domínio e DNS (R12)
Com o dono do domínio, criar um subdomínio de envio (por exemplo `avisos.<domínio>`) no Resend e publicar os registros que
ele mostrar (SPF e DKIM) mais o DMARC (`p=none` no início; `quarantine` depois de 30 dias sem falhas). Esperar o status
"verificado". Preço, limite (100/dia na camada gratuita) e região: conferir na data.

### Passo 2. Contrato
Resolver com o advogado o DPA do provedor e a transferência internacional (ADR-0015, perguntas ao advogado).

### Passo 3. Aplicar a migração
```bash
npx supabase migration list --remote      # 20261227000100 tem de aparecer também na coluna do projeto remoto
```
Seguindo a ordem da seção 0, ela já entrou. Se não entrou: `npx supabase db push --remote --dry-run` e depois `npx supabase db push --remote`.

### Passo 4. Segredos da função
Como na seção 2: `notepad ../segredos-email.env` (fora da pasta do projeto), com estas linhas, trocando os valores de exemplo (a chave do Resend é só de envio e restrita ao domínio):
```
RESEND_API_KEY=re_EXEMPLO
EMAIL_FROM_ADDRESS=avisos@avisos.exemplo.com.br
EMAIL_APP_URL=https://app.exemplo.com.br
EMAIL_APP_NAME=Obra360
```
`EMAIL_APP_URL` é só o endereço do site (`https://...`), sem caminho; com caminho, a função não envia.
```bash
npx supabase secrets set --env-file ../segredos-email.env
npx supabase secrets list    # deu certo se os quatro nomes aparecem
rm ../segredos-email.env     # só depois de conferir
```
A chave nunca vai à linha de comando, ao frontend nem ao repositório.

### Passo 5. Publicar a função
```bash
npx supabase functions deploy email-dispatch --no-verify-jwt
```

### Passo 6. Chave do agendador no Vault
Guardar no Vault a chave de servidor como descrito na seção 4 (tela Vault, segredo `obra360_service_key`): a secret key nova
(`sb_secret_*`) vai no cabeçalho `apikey`; a `service_role` antiga, no `Authorization: Bearer`.

### Passo 7. Agendamento (a cada 5 minutos)
**Agende só depois do passo 9** se for testar à mão: com o agendador ligado, ele pode enviar o e-mail antes de você e a
chamada manual devolve `"sent":0`. Nesse caso o e-mail já está na caixa e a mesma atualização não gera outro, o que também
é um resultado certo; confira em `app.email_outbox`. Para ligar o agendamento depois, volte a este passo.
No SQL Editor, trocar `SEUPROJETO` pelo id do projeto e rodar:
```sql
select cron.schedule('obra360-email-dispatch', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://SEUPROJETO.supabase.co/functions/v1/email-dispatch',
    headers := jsonb_build_object('apikey',
      (select decrypted_secret from vault.decrypted_secrets where name = 'obra360_service_key')),
    body := '{}'::jsonb,
    timeout_milliseconds := 100000)
$$);
```
O tempo limite fica acima do orçamento do lote da função (60 s para começar envios, mais até 20 s do último). O padrão do
`net.http_post` é 2.000 ms.
Com a chave antiga, trocar por `jsonb_build_object('Authorization', 'Bearer ' || (select ...))`.
Sem `pg_cron` ou sem `pg_net`, usar o agendador externo da seção 4 (`curl -fsS --max-time 100 -X POST "$SUPABASE_URL/functions/v1/email-dispatch"` com o mesmo
cabeçalho e a chave no segredo do agendador). É o agendador que faz a atualização agendada sair e que reenvia falhas.

### Passo 8. Ligar
**Só ligar com o remetente definitivo já verificado** (passo 1): aviso recusado com o remetente de teste não volta sozinho.
No SQL Editor. `enabled_since` é o corte: nada publicado antes dele é enviado.
```sql
update app.email_settings set updates_enabled = true, enabled_since = now(), daily_limit = 100;
```

### Passo 9. Testar na hora
1. Publicar uma atualização **DEMONSTRATIVO** numa obra DEMONSTRATIVO que tenha um cliente DEMONSTRATIVO com e-mail seu.
2. Sem esperar o agendador, rodar no SQL Editor só o `select net.http_post(...)` do passo 7 (sem o `cron.schedule`).
3. O `select net.http_post(...)` devolve um número. Alguns segundos depois, conferir a resposta **desse** número (trocar 123):
   `select status_code, content, timed_out from net._http_response where id = 123;`
   - `200` com `"sent":1`: enviado;
   - `200` com `"status":"not_configured"`: falta um segredo ou `EMAIL_APP_URL` está errado (passo 4);
   - `403`: chave errada no Vault ou no cabeçalho errado (passo 6).
4. O e-mail chega com o nome da obra e o link; rodar de novo não envia outro.

### Por que não chegou?
```sql
select status, error_code, attempts, count(*) from app.email_outbox group by 1, 2, 3 order by 1, 2;
```
| `status` / `error_code` | Significado e o que fazer |
|---|---|
| `pending` / `http_401` ou `http_403` | Chave vencida ou domínio não verificado. Corrigir (passos 1 e 4); sai sozinho. A execução responde 502 (veja `net._http_response`, passo 9). |
| `pending` / `http_429` | Limite do provedor. Sai quando o limite voltar. A execução responde 502 (como em 401 e 403), mesmo que parte do lote já tenha saído. |
| `pending` sem código | Ainda na fila, ou limite diário (`daily_limit`) atingido. |
| `failed` / `http_4xx` | O provedor recusou o envio (endereço, por exemplo). |
| `failed` / `result_unknown` | Não se sabe se saiu e já passaram 23 h; não é reenviado, para não duplicar. |
| `failed` / `max_attempts` ou `http_5xx` | Falhou 5 vezes. Conferir o status do provedor. |
| `failed` / `recipient_not_allowed` | Remetente de teste do Resend: só envia ao próprio dono da conta. Verificar o domínio. |
| `failed` / `idempotency_mismatch` | O endereço ou o nome da obra mudou entre duas tentativas. Não se sabe se o primeiro saiu; conferir no painel do Resend. |
| `failed` / `no_address` | O cliente não tem e-mail de login. |
| `cancelled` | Atualização arquivada, obra ou empresa inativa, ou cliente desvinculado antes do envio. |

### Atualizar a função com itens em envio
A chave de idempotência mudou (passou a levar remetente, nome e endereço do produto, além do destinatário). Item aceito pelo provedor com a chave antiga e que ficou sem a marca "enviado" sai de novo depois da atualização, e a pessoa recebe dois e-mails. Antes de atualizar a função com o e-mail ligado, confira que não há item em envio: `select count(*) from app.email_outbox where status = 'sending';` deve dar 0. A chave de idempotência da Resend vence em 24 h: um item que ficou em `sending` sem a marca por mais tempo que isso também pode sair de novo.

### Desligar e religar
- Desligar: `update app.email_settings set updates_enabled = false;` (para na hora; o pendente espera). Se preciso,
  `select cron.unschedule('obra360-email-dispatch');`. Chave exposta: revogar no Resend e repetir o passo 4.
- **Religar:** usar `update app.email_settings set updates_enabled = true;`. Repetir `enabled_since = now()` **pula para
  sempre** as atualizações publicadas enquanto estava desligado. Mesmo sem repetir, só entram as das últimas 48 h.

### Comportamento (para o suporte)
- A mesma atualização nunca gera dois pedidos para a mesma pessoa; o id do pedido vai ao Resend como `Idempotency-Key`.
- O destinatário é conferido de novo item a item, logo antes do envio. Depois de enviado não há como recolher.
- 401, 403 e 429 interrompem o lote e não gastam tentativa. Outras falhas temporárias gastam, com espera crescente.
- A fila guarda só ids e estado; o log da função traz contagens e códigos, sem endereço.
- Fora desta entrega (dependem do ADR): resumo diário, opt-out por obra, bounce e reclamação, aviso do C-04.

### Teste local com o Mailpit (para quem programa)
Com o Supabase local no ar e `"smtp_port"` habilitado em `supabase/config.jsonc`:
`npx supabase functions serve email-dispatch --env-file ../email-local.env` com `EMAIL_PROVIDER=smtp`,
`EMAIL_SMTP_URL=smtp://inbucket:1025`, `EMAIL_FROM_ADDRESS`, `EMAIL_APP_URL=http://localhost:5173`, `EMAIL_APP_NAME`;
ligar no banco local (passo 8), publicar e chamar a função com a service key local. A mensagem aparece na interface web do
Mailpit (porta `local_smtp.port`).

## 5. Ordem de aplicação das migrações

Aplicar em ordem de nome (é a ordem do `npx supabase db push --remote`). Cada uma tem a reversão no próprio cabeçalho ou no doc
de delegação do módulo.

1. `20261201000100_m01_helpers` → `20261201000200_m01_identidade` → `20261201000300_m01_rpcs` →
   `20261202000100_m01_fix_revisao_g03`
2. `20261203000100_painel_plataforma`
3. `20261204000100_c01_clientes_obras` → `20261205000100_c01b_endurecimento`
4. `20261206000100_m03_eap_progresso` → `20261206000200_m03_guard_project_access` → `20261207000100_m03b_templates_eap`
5. `20261208000100_m04a_fila_offline` → `20261209000100_m04b_fotos` → `20261209000200_m04b_permissao_fila`
6. `20261210000100_c02_rdo` → `20261211000100_m07a_fvs_nc`
7. `20261213000100_g02_portal_cliente` → `20261213000300_m07b_fvs_fotos` → `20261214000100_g02_linha_do_tempo_imutavel`
   → `20261214000200_c02_rdo_pdf`
8. `20261216000100_g02_publicar_agora_servidor` → `20261217000100_c04_exportacao`
9. `20261219000100_us21_auditoria_obra` → `20261220000100_us22_rdo_equipamentos` → `20261221000100_membros_permissoes`
   → `20261222000100_i5_sincronia_fvs_nc`
10. `20261223000100_c03_relatorios_ciencia` → `20261223000200_c03_exportacao` (a segunda inclui as tabelas do C-03 na lista de
    exportação do C-04) → `20261224000100_trilha_ciencia_leitura` → `20261225000100_trilha_ciencia_papeis`
11. `20261226000100_us22_rdo_servicos_fotos` → `20261227000100_us18_email_nova_atualizacao` (a segunda cria a fila
    desligada; sem efeito até a seção 4b)
12. `20261228000100_mfa_admin_plataforma` (seção 6b) → `20261229000100_acesso_suspenso_removido_arquivada` →
    `20261230000100_senha_nao_usada` (conferir o gatilho, abaixo)
13. `20261231000100_grants_data_api` (#118; conferir os acessos, abaixo)
14. `20261231000200_exportacao_paginacao_por_chave` → `20261231000300_c01_cliente_criacao_idempotente` →
    `20261231000400_grants_reenvio_pdf` (#151; conferir os acessos, abaixo) → `20270101000100_portal_endereco_resumido`
    (#161: o portal mostra só bairro e cidade/UF, nunca o texto livre do endereço) → `20270102000100_art_cadastro_id` (#174); as seguintes seguem a ordem do nome do arquivo

**Acessos da Data API.** Projeto novo da Supabase não concede acesso automático ao schema `public` (changelog 45329,
<https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically>, consultado
em 18/12/2026): o app só lê o que as migrações concedem. **Na homologação, antes de qualquer outra conferência**, deixar
**Automatically expose new tables** desmarcado ao criar o projeto, como em produção, e conferir:
```sql
select has_column_privilege('authenticated', 'public.organizations', 'name', 'SELECT') as empresas,
       has_column_privilege('authenticated', 'public.organization_members', 'role', 'SELECT') as membros,
       has_column_privilege('authenticated', 'public.profiles', 'full_name', 'SELECT') as perfis,
       has_column_privilege('service_role', 'public.attachments', 'storage_key', 'SELECT') as anexos,
       has_column_privilege('service_role', 'public.data_exports', 'parts', 'SELECT') as exportacoes,
       has_column_privilege('service_role', 'public.document_versions', 'attachment_id', 'SELECT') as documentos,
       has_column_privilege('service_role', 'public.documents', 'published_version_id', 'SELECT') as reenvio_pdf;
```
As sete colunas vêm `true` (sem a última, todo reenvio de PDF de projeto grava uma versão a mais). Depois, **entrar com um usuário comum** (engenheiro convidado, não administrador da plataforma): deu
certo se a tela inicial mostra o nome da empresa. Se o app mostrar "permission denied for table", faltou GRANT: parar e chamar quem mantém o código.

**Gatilho `drop_unused_password`** (remove a senha não usada quando o e-mail é confirmado). Conferir na primeira publicação e
**depois de cada atualização do Supabase Auth**, porque a tabela `auth.users` é gerida pela Supabase e pode mudar:
```sql
select tgname, tgenabled from pg_trigger where tgname = 'drop_unused_password' and tgrelid = 'auth.users'::regclass;
```
Tem de vir uma linha com `tgenabled = O`. O teste de comportamento roda no CI (pgTAP 31 e o passo "E2E com confirmação de
e-mail") com a versão do Auth da CLI do projeto, que pode ser diferente da do projeto hospedado.

Antes de aplicar em produção:
1. **Homologação primeiro:**
   - aplicar as mesmas migrações num projeto de homologação e rodar o checklist da seção 6. O checklist precisa de um site:
     use uma **conta Cloudflare própria da homologação** (o Worker `obra360-web` serve um ambiente só; na mesma conta, o
     deploy de um troca o banco do outro);
   - os testes do banco (pgTAP) já rodam no CI da revisão aprovada; `npx supabase test db` sem flag usa só o banco local.
2. **Conferir o projeto ligado** (seção 0) e rodar `npx supabase db push --remote --dry-run`. Ele lista as migrações que vão entrar; em projeto novo, a
   última é a de nome mais novo em `supabase/migrations` (`ls supabase/migrations | tail -1`).
3. **Backup** (o deploy exige o arquivo da cópia, com menos de 60 minutos e fora da pasta do projeto):
   - Com PITR ou backups diários do plano: anotar o horário antes do push (plano e retenção: conferir na data).
   - Sem eles, três arquivos (documentação da Supabase, "Backup and Restore using the CLI",
     <https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore>, consultada em 18/12/2026):
     `npx supabase db dump --remote -f ../papeis.sql --role-only`, `npx supabase db dump --remote -f ../estrutura.sql` e
     `npx supabase db dump --remote -f ../dados.sql --use-copy --data-only`. O de dados tem de trazer as contas (`auth.users`):
     conferir que o arquivo menciona `"auth"."users"`.
   - O dump tem dado pessoal: tratar como descrito na seção 0.
   - **O dump não inclui os arquivos do Storage** (fotos, PDFs, ZIPs): só o registro deles no banco. Copiar os arquivos à
     parte e testar a restauração em homologação.
4. **Aplicar:** `npx supabase db push --remote`.
5. **Conferir:** `npx supabase migration list --remote` mostra todas as versões nas duas colunas (local e remoto), e
   a de nome mais novo em `supabase/migrations` aparece na remota.

Se o `db push` falhar no meio:
- cada migração roda na própria transação, então as que já entraram ficam e a que falhou não fica;
- uma migração corretiva **posterior não resolve**: o `db push` segue a ordem e para de novo na que falhou, antes de chegar
  à nova;
- **em projeto novo e vazio: parar e chamar quem mantém o código**, com a mensagem de erro e o resultado de
  `npx supabase migration list --remote`. Não editar migração já mergeada por conta própria; a correção passa por revisão e CI;
- em projeto com dados, também parar: a saída depende do erro e é decidida com o backup em mãos.

Restauração:
- Pelo painel (Database > Backups ou PITR), se o plano tiver.
- Sem o painel: num **projeto Supabase novo e limpo** (nunca sobre o que está em uso), com `psql`, na ordem e com as opções da
  mesma documentação. O `psql` não vem com o Git Bash: instalar o PostgreSQL (só os "Command Line Tools") e conferir com
  `psql --version`.
  ```bash
  psql --single-transaction --variable ON_ERROR_STOP=1 --file ../papeis.sql --file ../estrutura.sql \
    --command 'SET session_replication_role = replica' --file ../dados.sql --dbname "TEXTO_DE_CONEXAO"
  ```
  - **Gatilhos em `auth` e `storage` não vêm no dump** (mesma fonte, "Schema changes to auth and storage"). Recriar, copiando o
    `create trigger` das migrações: o que cria o perfil (`20261201000200_m01_identidade`), `drop_unused_password`
    (`20261230000100`) e `protect_photo_objects`, `protect_rdo_pdf_objects` e `protect_c03_report_object` (`m04b_fotos`,
    `c02_rdo_pdf`, `c03_relatorios_ciencia`). Conferir:
    `select tgname from pg_trigger where tgrelid in ('auth.users'::regclass, 'storage.objects'::regclass) and not tgisinternal;`
  - Segredos, autenticação, chaves, Vault e agendamentos também não vêm: refazer pelas seções 0, 2 e 4.
  - **Só considerar restaurado depois de um login** de uma conta que existia antes, vendo os dados dela.
- Ensaiar em homologação antes de precisar.

Depois de reverter uma migração à mão (seção 7), alinhar o histórico com
`npx supabase migration repair --status reverted 20261225000100` (exemplo: a versão da migração revertida).

## 5b. Frontend estático e cabeçalhos de segurança **[DEPLOY-01]**

Hospedagem: Cloudflare Workers Static Assets (ADR-0007), configurada em `wrangler.jsonc`: só assets, sem Worker
próprio, e `not_found_handling = "404-page"` (página própria em `public/404.html`).
- O fallback "single-page-application" ficou de fora porque devolveria `index.html` com 200 para qualquer arquivo
  ausente, inclusive um chunk antigo em `/assets/*`, que ainda levaria o cache imutável.
- As rotas do app vão para o `index.html` por `public/_redirects` (reescrita 200). O teste `src/app/spaRoutes.spec.ts`
  falha se uma rota do router ficar sem linha ali.
- Endereço fora das rotas do app dá 404.

1. Build com as variáveis **do ambiente de destino** (todas públicas; ver seção 2):
   - No Git Bash:
     `VITE_SUPABASE_URL=https://SEUPROJETO.supabase.co VITE_SUPABASE_ANON_KEY=sb_publishable_EXEMPLO VITE_APP_NAME=Obra360 VITE_PRIVACY_CONTACT_EMAIL=privacidade@exemplo.com.br npm run build`.
   - Antes do build, rodar `npm ci` na revisão aprovada (seção 0). Trocar os valores de exemplo pelos do ambiente; a chave
     pública é a `sb_publishable_*` (ou a `anon` antiga). Sem e-mail de privacidade decidido, omitir a variável.
   - O build gera `dist/_headers` a partir do modelo `public/_headers`, com a origem de `VITE_SUPABASE_URL` na CSP
     (`connect-src` e `img-src`).
   - **Sem a variável, o build falha.** Nada de origem fixa no código.
   - Build feito para um projeto e publicado em outro quebra a API e as fotos por CSP. Refazer o build por ambiente.
2. Conferir `dist/_headers` antes de publicar: nenhum `{{SUPABASE_ORIGIN}}` sobrando, e a origem é a do projeto certo.
3. Publicar: `npx wrangler@4.176.0 deploy`, ou a action no CI quando existir.
   - **[PENDENTE]** Ainda não existe publicação pelo GitHub Actions (só `ci.yml` e `codeql.yml`); hoje o deploy é o script ou o
     `wrangler deploy` à mão. Quando a action existir, ela usará `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` como segredos do GitHub, nunca no repositório.
   - Esse é o **token de deploy**, só com permissão de editar Workers. Não é o token de Browser Rendering da seção 2.
   - A hospedagem é **Workers Static Assets**, não Cloudflare Pages. Não criar um projeto Pages no painel: o
     `wrangler deploy` cria e atualiza o Worker sozinho.
4. Conferir na URL publicada. **Primeiro no
   endereço que o próprio deploy devolveu** (`https://obra360-web.suaconta.workers.dev`), com `*_ALLOWED_ORIGIN`, `EMAIL_APP_URL`
   (se usado) e as URLs da autenticação apontando para ele (`VITE_SUPABASE_URL` continua sendo o endereço da Supabase); **repetir tudo no domínio próprio** depois de associado. Nos exemplos,
   `app.exemplo.com.br` é o endereço que está sendo conferido.
   - **Obrigatório antes do primeiro acesso do administrador:** `curl -sI https://app.exemplo.com.br/auth/callback` dá 200 com
     `content-type: text/html` (o E2E usa um servidor local que imita a reescrita; a da Cloudflare só se confere aqui).
   - `curl -sI https://app.exemplo.com.br/` traz `content-security-policy`, `strict-transport-security`,
     `x-content-type-options: nosniff`, `referrer-policy` e `permissions-policy`, e `cache-control: no-cache`;
   - `curl -sI https://app.exemplo.com.br/assets/index-EXEMPLO.js` traz `cache-control: public, max-age=86400` (o valor de
     `public/_headers`); o nome real do arquivo está em `dist/assets` depois do build (`ls dist/assets`);
   - **[HIPÓTESE a confirmar no 1º deploy]** a documentação não garante estes dois pontos, e ainda não foram testados
     no Cloudflare:
     - `curl -sI https://app.exemplo.com.br/org/x/obras/y/eap` dá 200 com HTML (a reescrita do `_redirects`);
     - `curl -sI https://app.exemplo.com.br/assets/nao-existe.js` dá **404**, sem `immutable` nem `max-age` de 1 ano.
   - **Cabeçalhos do 404:** no primeiro deploy, conferir com `curl -sI https://app.exemplo.com.br/nao-existe` e com o `/assets/nao-existe.js` se o
     `_headers` também vale na resposta 404: CSP, HSTS, `nosniff`, COOP e, em `/assets/*`, CORP.
   - no console do navegador, nenhuma violação de CSP (o E2E `playwright.headers.config.ts` cobre isso no CI).
5. PWA: `sw.js` e `manifest.webmanifest` já saem com `no-cache, must-revalidate`, e a CSP já
   tem `worker-src 'self'` e `manifest-src 'self'`.
6. CSP sem `wss://`: o app não usa Realtime. Logotipo do portal só do Storage do projeto: URL de outro domínio cai
   no monograma, e a CSP não é afrouxada para ele.
7. Domínio e serviço extra:
   - Domínio próprio: o DNS precisa estar na Cloudflare (ADR-0007). Passos (nomes do painel: conferir na data):
     - associar o domínio ao Worker em Workers > (o Worker) > Settings > Domains & Routes > Custom Domain;
     - em SSL/TLS, modo **Full (strict)** e **Always Use HTTPS** ligado;
     - decidir entre `www` e o domínio raiz e redirecionar o outro.
   - HSTS: depois que o navegador recebe o cabeçalho, só aceita HTTPS no domínio pelo tempo do `max-age`. Antes de
     incluir subdomínios na regra, confirmar que todos têm HTTPS.
   - Ao trocar a origem temporária pelo domínio próprio, atualizar também `EMAIL_APP_URL` (seção 4b), se os avisos por e-mail
     estiverem ligados: senão os e-mails continuam levando ao endereço antigo.
   - E `*_ALLOWED_ORIGIN` (seção 2) e as URLs da
     autenticação (seção 0).
   - Se entrar um serviço externo (ex.: monitoramento de erros), a origem dele precisa ser acrescentada à CSP no
     modelo `public/_headers`. Sem isso, o navegador bloqueia.

## 6. Checklist de fumaça pós-deploy

Usar uma empresa e uma obra **DEMONSTRATIVO**, nunca dados de cliente real.

- [ ] **Login**:
  - entrar com e-mail; o link chega e volta ao domínio certo, não a `localhost`;
  - pedir de novo e, desta vez, entrar **pelo código** do mesmo e-mail, sem tocar no link (testar com um e-mail novo, que
    usa o modelo "Confirm sign up", e com um já cadastrado, que usa "Magic link or OTP");
  - num **iPhone real**, com o app instalado na tela de início, entrar pelo código dentro do app;
  - o aceite de termos grava a versão;
  - criar empresa;
  - convidar engenheiro e cliente; copiar o link de cada convite, enviar à mão e conferir que os dois aceitam.
- [ ] **Administrador da plataforma** (seção 6b): o `/dev` pede o cadastro do segundo fator na primeira vez e só o código nos
  logins seguintes; recarregar a tela não pede de novo. Quem não é administrador não chega ao `/dev`.
- [ ] **Convite protegido**:
  - gerar um convite para um e-mail, entrar com **outro** e-mail e abrir o link: a resposta é "Este convite foi enviado
    para outro e-mail";
  - conta sem e-mail confirmado não entra, então não aceita convite. Conferir a configuração (Git Bash; a chave é a
    pública, e o e-mail é um endereço seu, que você não vai confirmar):
    ```bash
    curl -s "https://SEUPROJETO.supabase.co/auth/v1/signup" -H "apikey: sb_publishable_EXEMPLO" \
      -H "Content-Type: application/json" -d '{"email":"seu-email+teste@exemplo.com.br","password":"Demonstrativo-123"}'
    curl -s "https://SEUPROJETO.supabase.co/auth/v1/token?grant_type=password" -H "apikey: sb_publishable_EXEMPLO" \
      -H "Content-Type: application/json" -d '{"email":"seu-email+teste@exemplo.com.br","password":"Demonstrativo-123"}'
    ```
    A primeira resposta **não** pode trazer `access_token`; a segunda é recusada por e-mail não confirmado. Se vier
    `access_token`, a confirmação está desligada: ligar antes de qualquer convite. Depois, apagar o usuário em
    Authentication > Users.
- [ ] **Storage fechado** (depois do item **Foto**, abaixo): no SQL Editor, pegar o caminho de uma foto **DEMONSTRATIVO** já
  enviada pelo app: `select storage_key from public.attachments where kind::text = 'photo' and upload_status = 'complete' order by created_at desc limit 1;`
  e conferir `select public from storage.buckets where id = 'org-files';` (tem de vir `false`). No Git Bash, trocando o
  caminho pelo resultado; deu certo se **não** vier 200:
  ```bash
  CAMINHO='cole-aqui-o-storage_key'
  curl -s -o /dev/null -w '%{http_code}\n' "https://SEUPROJETO.supabase.co/storage/v1/object/public/org-files/$CAMINHO"
  ```
- [ ] **HTTPS**: `http://app.exemplo.com.br/` redireciona para `https://`.
- [ ] **Obra e EAP**: criar obra, aplicar modelo de EAP, lançar progresso; o percentual da obra muda.
- [ ] **Qualidade** (depois de **Obra e EAP**): precisa de um serviço com "Exige inspeção" e a execução finalizada, e de um
      modelo de FVS com versão publicada. Preencher uma FVS com item reprovado; a NC abre vinculada; aprovar depois da correção.
- [ ] **Foto**: no celular (modo campo), foto do serviço em até 3 toques; aparece na obra; a variante do cliente não
      tem EXIF. Para conferir, baixar a foto pelo portal e abrir as propriedades do arquivo (Windows: Propriedades >
      Detalhes). Não pode haver GPS nem modelo do aparelho.
- [ ] **Offline**: modo avião, registrar progresso e foto, voltar a conexão; o indicador de pendentes zera.
- [ ] **RDO**: abrir, preencher, fechar; o fechado não aceita edição, só adendo.
- [ ] **PDF de documento**: enviar PDF, abrir pela tela (link curto).
- [ ] **PDF real de RDO e de relatório**: siga "PDF com a Cloudflare de verdade", logo abaixo desta lista.
- [ ] **Relatório e ciência**: gerar relatório, compartilhar link, abrir no celular sem login, registrar
      ciência; revogar o link e conferir que ele deixa de abrir. Um PDF aberto logo antes da revogação ainda baixa por até 30 s.
- [ ] **Portal**: entrar como cliente; vê só a própria obra, avisos publicados e fotos marcadas como visíveis.
- [ ] **Exportação**: como admin, solicitar; acompanhar até "Pronta"; gerar links; baixar as partes; o
      `manifest.json` confere (contagens e SHA-256); engenheiro não vê a tela.
- [ ] **Agendamentos**:
  - `select * from cron.job_run_details order by start_time desc limit 10;` sem erro depois da primeira execução. Essa
    consulta só mostra se o SQL do job rodou.
  - A resposta HTTP dos jobs fica em `select id, status_code, content from net._http_response order by created desc limit 10;`.
    **Essa lista mistura todos os jobs** (limpezas e e-mail): um 200 ali pode ser de outro job. Para conferir cada limpeza,
    rode à mão o `select net.http_post(...)` dela (sem o `cron.schedule`), anote o número devolvido e leia só **essa**
    resposta: `select status_code, content from net._http_response where id = 123;` (trocar 123). Esperado: PDFs
    `{"cleared":0}`, fotos `{"cleared":0}`, ZIPs `{"cleared":0,"pending":0}`, todos com 200.
  - Os logs de cada função ficam no painel, em Edge Functions > (a função) > Logs.
- [ ] **E-mail "nova atualização"** (só depois da seção 4b): a atualização DEMONSTRATIVO publicada gera um e-mail só com o nome da obra e o link; a mesma atualização não gera um segundo.
- [ ] **Isolamento**: com um usuário da empresa B, nenhuma obra, foto ou exportação da empresa A aparece.

### PDF com a Cloudflare de verdade

Os testes automáticos usam um renderizador falso: gravação, links e download são testados, mas a página do PDF de
verdade (layout, acentos, rodapé, token e tempo da Cloudflare) só aparece aqui. Faça com dados **DEMONSTRATIVO**, logo
depois do primeiro deploy e sempre que o token da Cloudflare mudar.

1. No site publicado, entre como administrador, abra uma obra DEMONSTRATIVO e o RDO de hoje. Preencha o clima e a
   condição de trabalho dos dois turnos e clique em **Fechar RDO**.
2. Clique em **Gerar PDF**. Deu certo se aparecer "PDF pronto." com o código SHA-256 do arquivo.
3. Clique em **Baixar PDF** e abra o arquivo. Confira:
   - o cabeçalho tem o nome da obra e o dia da semana;
   - os acentos estão certos;
   - o rodapé tem o identificador da exportação e "página x de y";
   - o aviso do ADR-0006 aparece.
4. No PowerShell, na pasta do download, rode `Get-FileHash .\rdo-*.pdf -Algorithm SHA256`. O código tem de ser igual
   ao da tela.
5. Clique em **Gerar PDF** de novo, no mesmo período. O código tem de ser o mesmo, porque o arquivo é reaproveitado, não
   refeito.
6. Em **Relatórios**, gere um relatório semanal com **Publicar no portal** marcado e uma foto visível ao cliente no
   período. Clique em **Abrir PDF**: a foto aparece e o período está certo.
7. Clique em **Criar link** e abra esse link num celular sem login. Clique em **Acessar relatório**: abre o mesmo PDF.

Deu errado se aparecer "Não foi possível gerar o PDF" ou "Não foi possível gerar o relatório" (erro na Cloudflare).
Também deu errado se aparecer "ainda não foi configurada" (faltam `CLOUDFLARE_ACCOUNT_ID` ou o token nos segredos).
Nesses casos, veja os logs de `rdo-pdf` e `report-pdf` no painel da Supabase (Edge Functions > a função > Logs) e o uso
do Browser Rendering no painel da Cloudflare.

## 6b. Segundo fator do administrador da plataforma

O painel `/dev` e as RPCs `platform_*` só respondem a sessão com segundo fator (AAL2, ADR-0009; migração
`20261228000100_mfa_admin_plataforma`). Só afeta quem está em `app.platform_admins`.
- O TOTP (aplicativo autenticador) é gratuito e vem ligado nos projetos hospedados (documentação da Supabase,
  "Multi-Factor Authentication (TOTP)", <https://supabase.com/docs/guides/auth/auth-mfa/totp>, consultada em 18/12/2026).
  Não ligar o fator por telefone, que é pago.
- **Cadastrar logo depois de liberar o administrador:** entrar, abrir `/dev`, ler o QR code e confirmar o código. Até o
  primeiro cadastro, quem tiver acesso à caixa de e-mail do administrador pode cadastrar o próprio aplicativo.
- Ao confirmar o fator, as outras sessões abertas dessa pessoa podem ser encerradas: enviar antes o que estiver pendente
  no modo campo.
- Publicar a migração e o frontend juntos: o frontend antigo abre o `/dev` e só mostra erro depois da migração.

**Perdeu o celular** (quem tem acesso ao painel da Supabase; não há atalho no app):
1. Confirmar por outro meio que o pedido é mesmo do administrador.
2. No SQL Editor, apagar o fator e encerrar as sessões (trocar o e-mail):
   ```sql
   delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'seu-email@exemplo.com');
   delete from auth.sessions where user_id = (select id from auth.users where email = 'seu-email@exemplo.com');
   ```
3. A pessoa entra de novo pelo link, abre `/dev` e cadastra o aparelho novo. Um token já emitido ainda vale até vencer
   (tempo do JWT do projeto). Se o celular foi roubado com o e-mail aberto: tirar a linha de `app.platform_admins`, proteger o
   e-mail, fazer o passo 2, devolver a linha e cadastrar o aparelho novo na mesma hora (sem a linha, o `/dev` não abre).

## 7. Reversão

Antes de qualquer comando abaixo, conferir o projeto ligado (seção 0).

- **Frontend**: publicar de novo o build anterior (o app não guarda estado no servidor do frontend). No Workers:
  `npx wrangler@4.176.0 rollback`, ou `npx wrangler@4.176.0 deploy` a partir do commit anterior. Se uma CSP nova bloquear algo, reverter
  o `public/_headers` e refazer o build.
  - **Voltar para uma versão anterior ao PWA (#39):** não usar `npx wrangler@4.176.0 rollback` nem publicar o build puro. Sem `/sw.js` no
    servidor, o service worker já instalado continua servindo a versão ruim nos aparelhos. Passos:
    1. gerar o build do commit anterior;
    2. copiar `scripts/sw-desligamento.js` (do commit atual) para `dist/sw.js`;
    3. `npx wrangler@4.176.0 deploy` e conferir com `curl -s https://app.exemplo.com.br/sw.js` que o arquivo publicado é o de desligamento.

    Ao abrir ou voltar ao app, o aparelho troca o worker antigo por este, que apaga o código guardado e se remove. A aba sem
    edição aberta recarrega sozinha; se a versão ruim nem abrir, a abertura seguinte já vem da rede. A fila de envios
    (IndexedDB) não é tocada. Manter esse `/sw.js` em todo deploy até publicar de novo uma versão com PWA, que o substitui:
    aparelhos que ficaram sem abrir o app ainda têm o worker antigo.
  - **Voltar para outra versão com PWA:** publicar normalmente; o `/sw.js` dela aparece como "Nova versão disponível". Se a versão
    ruim não chegar a mostrar o aviso, publicar antes o de desligamento, como acima.
- **Edge Functions**: voltar para o commit anterior aprovado (`git checkout a1b2c3d`) e publicar de novo.
  - Se ele tem `_shared/server-key.ts` (chaves novas): os mesmos comandos da seção 1, com `--no-verify-jwt`.
  - Se é **anterior às chaves novas**, ele só aceita as antigas. Nesta ordem:
    1. No painel, deixar as chaves antigas (`anon`, `service_role`) ativas.
    2. Refazer e publicar o frontend com a `anon` em `VITE_SUPABASE_ANON_KEY` (senão o link compartilhado é recusado).
    3. Publicar as funções **sem** `--no-verify-jwt` (`npx supabase functions deploy project-pdf` e, uma por comando,
       `project-photo`, `rdo-pdf`, `report-pdf`, `data-export`).
    4. Vault (e agendador externo, se houver) com a `service_role`, e os jobs com `Authorization: Bearer`.
  - Remover uma função nova: `npx supabase functions delete nome-da-funcao` (os dados no banco ficam).
- **Banco**: não há "down" automático. Cada migração documenta a reversão (cabeçalho do arquivo ou
  `docs/delegacao/NOME-DO-MODULO-execucao.md`). Reverter na ordem inversa da aplicação, só as migrações novas, e sempre
  depois do backup. Registros críticos (RDO fechado, FVS aprovada, ciência, auditoria) são imutáveis por desenho:
  reverter estrutura não pode apagar evidência (ADR-0004); na dúvida, desligar a funcionalidade no frontend e manter
  as tabelas.
- **Agendamentos**: `select cron.unschedule('obra360-cleanup-project-pdf');` (um por job).
  Se houver **agendador externo**, ele não é parado por nada no banco, nem por restaurar um dump: desativá-lo à parte.
- **Segredos**: `npx supabase secrets unset RESEND_API_KEY` (um nome por vez; este é o exemplo) para os que deixarem de ser usados; trocar a service key se ela tiver
  sido exposta.

## Pendências

- Testar em homologação o login, os PDFs, o link compartilhado e os agendadores com as chaves novas antes de desativar
  as antigas.
- A chave antiga continua valendo no agendador enquanto `SUPABASE_SERVICE_ROLE_KEY` existir no ambiente; retirar esse
  caminho do código quando ela for desativada.
- [HIPÓTESE] Desativar as chaves antigas no painel pode não retirar `SUPABASE_SERVICE_ROLE_KEY` das funções, e o agendador
  continuaria aceitando a antiga. Testar em homologação; se ela ainda for injetada, trocar o segredo JWT do projeto.
- Revisão do aviso legal dos PDFs (RDO e relatórios) por advogado ou RT, antes do uso com cliente real.
- Conferir por `curl` os cabeçalhos da resposta 404 no primeiro deploy (seção 5b, item 4).
- Conferir na data:
  - `pg_cron` e `pg_net` no plano;
  - limite global de upload (maior que `DATA_EXPORT_MAX_PART_MB`, padrão 45 MB);
  - PITR e backups;
  - plano e cota do Cloudflare Browser Rendering;
  - pausa automática do projeto gratuito da Supabase por inatividade;
  - tempo e memória das Edge Functions (ZIP de até 100 MB, PDFs);
  - egress e armazenamento;
  - limite de e-mails da autenticação.
- Criar o job `obra360-cleanup-data-export` (seção 4), obrigatório, e fazer a conferência semanal.
- E-mail "nova atualização" (US-18): código pronto e desligado; ligar depende do aceite do ADR-0015 e do domínio (seção 4b). O aviso do C-04 e os e-mails de autenticação (SMTP próprio) continuam fora.
- E-mail do canal do titular LGPD (`VITE_PRIVACY_CONTACT_EMAIL`, seção 2): ainda não decidido (R12). Sem ele, o app
  mostra só um texto neutro; definir antes do uso com cliente real e conferir na tela de aceite, no perfil e no portal.
  O app só mostra o contato: não registra nem encaminha pedidos. Antes de publicar, validar com o advogado:
  - quem responde: a construtora (controladora) ou a plataforma, que encaminha a ela; o texto ao titular deve dizer isso;
  - responsável pelo canal (encarregado), prazo interno de resposta e onde fica o histórico dos pedidos;
  - caixa funcional e monitorada (ex.: `privacidade@exemplo.com.br`), nunca um e-mail pessoal: o valor fica público no app;
  - o mesmo e-mail dentro do texto versionado da política de privacidade (o que a pessoa aceita é o documento);
  - pedido de exclusão: evidências técnicas têm retenção mínima de 5 anos após a entrega (ADR-0004).

## Próximo passo

Com #12, #21 e #22 na main, refazer este roteiro numa homologação: aplicar as migrações do zero, publicar as
funções, configurar segredos e agendamentos e rodar o checklist da seção 6, registrando o resultado aqui.
