# Roteiro de implantação (Supabase + frontend)

Data: 11/12/2026 · Base: `origin/main` em `770a9bb`.
- O #12 (RDO em PDF) já está na main: os itens **[PR #12]** valem.
- Ainda abertos: #21 (relatórios, ciência e links), #22 (exportação dos dados), #34 (PERF-03, capas do portal), #39
  (PWA) e #45 (DEPLOY-01, cabeçalhos e CSP).
- Itens marcados **[PR #N]** só valem depois do merge desse PR.

Preços, limites e planos de fornecedor (Supabase, Cloudflare): **conferir na data**. Este roteiro lista só nomes de
variáveis e segredos, nunca valores; os valores ficam no cofre do ambiente.

## 0. Antes de começar

### Ordem de execução
As seções abaixo são referência por assunto. Para implantar, siga esta ordem, porque buckets, tabelas, funções de
banco e agendamentos dependem das migrações:
1. Pré-requisitos e LGPD (esta seção).
2. Extensões do banco (seção 4, primeiro passo).
3. Migrações (seção 5).
4. Conferência dos buckets (seção 3).
5. Autenticação (esta seção).
6. Segredos (seção 2).
7. Edge Functions (seção 1).
8. Agendamentos (seção 4).
9. Frontend (seção 5b).
10. Checklist (seção 6).

### Pré-requisitos
- Supabase CLI e Node instalados; conta na Supabase e na Cloudflare.
- `supabase login` e `supabase link --project-ref <id do projeto>`.
- `npx wrangler login`, ou o token de deploy da seção 5b.
- **Antes de todo comando que altera o ambiente** (`supabase db push`, `supabase functions deploy`, `supabase
  functions delete`, `supabase secrets set` e `supabase secrets unset`):
  - conferir o projeto ligado com `supabase projects list`; o ligado aparece marcado;
  - confirmar se é homologação ou produção.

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
  - em `Redirect URLs`, incluir `https://<domínio>/auth/callback`;
  - sem isso, os links de login e de convite apontam para `localhost`.
- **SMTP próprio:** configurar em Authentication > Emails. O envio padrão da Supabase tem limite baixo e não serve para
  produção (limite: conferir na data).
- Usando primeiro a origem temporária (`*.workers.dev`), cadastrar a origem temporária e trocá-la quando o domínio
  próprio entrar.

### Termos usados
- **JWT:** token assinado que identifica a sessão.
- **Gateway:** a porta de entrada das Edge Functions.
- **CSP:** lista de origens que o navegador aceita carregar.
- **HSTS:** obriga o navegador a usar HTTPS no domínio.
- **PITR:** restauração do banco num instante escolhido.
- **pgTAP:** testes do banco.
- **LCP:** tempo até o maior elemento da tela aparecer.
- **EXIF:** metadados da foto, inclusive a localização.

## 1. Edge Functions

Não há `supabase/config.toml` no repositório, então todas as funções sobem com o padrão `verify_jwt = true`: o
gateway só aceita requisição com JWT válido (sessão do usuário, chave anon ou service key legada). Todas as funções
validam o token e a origem por conta própria.

| Função | Origem | verify_jwt | Ações | Quem chama |
|---|---|---|---|---|
| `project-pdf` | main | true (padrão) | upload multipart, abrir/baixar (JSON), `?action=cleanup` | navegador (sessão); cron (service key) |
| `project-photo` | main | true (padrão) | envio, abrir variante, `?action=cleanup` | navegador (sessão); cron (service key) |
| `rdo-pdf` | **[PR #12]** | true (padrão) | preparar, renderizar e finalizar PDF de RDO | navegador (sessão) |
| `report-pdf` | **[PR #21]** | true (padrão) | gerar/abrir relatório; `shared` (link compartilhado por token) | navegador (sessão); portal por link (chave anon) |
| `data-export` | **[PR #22]** | true (padrão) | `request`, `links`, `continue`, `cleanup` | navegador (sessão admin); a própria função e o cron (service key) |

[HIPÓTESE] Se o projeto usar as chaves novas (`sb_publishable_*` / `sb_secret_*`, que não são JWT), o gateway com
`verify_jwt = true` recusa as chamadas feitas só com a chave: a continuação do `data-export`, os crons de limpeza e o
link compartilhado do `report-pdf`. Nesse caso, publicar essas funções com `--no-verify-jwt` (elas já validam token e
origem) e conferir na data o comportamento do gateway.

Cuidados com `--no-verify-jwt`:
- **Toda nova publicação da função precisa repetir a flag.** Uma publicação sem ela volta silenciosamente para
  `verify_jwt = true`, e os crons e o link compartilhado deixam de funcionar.
- Fixar a escolha num `supabase/config.toml` versionado (`[functions.<nome>] verify_jwt = false`) evita esse erro e fica
  registrado em revisão.
- Desligar a checagem do gateway não abre a função: cada uma continua validando token, papel e origem no próprio código.
  Só desligar nas funções que precisam e registrar quais.

Publicação (uma por função):

```bash
supabase functions deploy project-pdf
supabase functions deploy project-photo
supabase functions deploy rdo-pdf       # [PR #12]
supabase functions deploy report-pdf    # [PR #21]
supabase functions deploy data-export   # [PR #22]
```

**[FATO] PR #34 (PERF-03): publicar a Edge Function `project-photo` junto com o front.** O portal passa a pedir as
capas pelo modo `{ covers: true }` da função. Front novo com a função antiga não quebra a tela: o pedido de capas falha,
e cada miniatura cai no pedido normal. Mas aí o ganho de LCP some. Publicar a função antes, ou no mesmo deploy do front.

## 2. Variáveis e segredos por função

`SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` são injetadas pela plataforma em todas as funções.
`service_role` nunca vai para o frontend.

| Função | Segredos a configurar (`supabase secrets set`) |
|---|---|
| `project-pdf` | `PROJECT_PDF_ALLOWED_ORIGIN` |
| `project-photo` | `PROJECT_PHOTO_ALLOWED_ORIGIN` |
| `rdo-pdf` **[PR #12]** | `PROJECT_PDF_ALLOWED_ORIGIN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |
| `report-pdf` **[PR #21]** | `PROJECT_PDF_ALLOWED_ORIGIN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |
| `data-export` **[PR #22]** | `DATA_EXPORT_ALLOWED_ORIGIN` |

Exemplo (valores fictícios; cada comando grava no projeto ligado):

```bash
supabase secrets set PROJECT_PDF_ALLOWED_ORIGIN=https://app.exemplo.com.br
supabase secrets set PROJECT_PHOTO_ALLOWED_ORIGIN=https://app.exemplo.com.br
supabase secrets list   # mostra só os nomes
```

O token não deve ir na linha de comando, porque fica no histórico do terminal. Usar
`supabase secrets set --env-file <arquivo>`, com um arquivo fora do repositório, e apagar o arquivo em seguida.

- `*_ALLOWED_ORIGIN`:
  - É a origem exata do frontend, por exemplo `https://app.exemplo.com.br`, sem barra no fim. Sem ela, a função
    responde 503 ao navegador.
  - Testando antes do domínio próprio, usar a origem temporária (`https://<nome>.<conta>.workers.dev`). Ao virar o DNS,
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
- `VITE_APP_NAME` (o nome do produto é configuração, por risco de marca).

**Toda variável `VITE_*` é pública:** vai em texto aberto no JavaScript que o navegador baixa. Nunca pôr segredo nelas,
nem a service key, nem token da Cloudflare.

## 3. Buckets

Criados pelas migrações; todos privados, sem política em `storage.objects` para `anon`/`authenticated`. Todo acesso
passa pelas funções (service role), depois da checagem de permissão no banco, com URL assinada curta.

| Bucket | Origem | Tipos | Tamanho máx. | Observações |
|---|---|---|---|---|
| `org-files` | main | `application/pdf`, `image/jpeg`, `image/webp` | 15 MB | Documentos, fotos (display, miniatura, original) e PDFs de RDO/relatório **[PR #12/#21]**. Trigger `protect_photo_objects` impede apagar ou trocar objeto de foto registrada (evidência, ADR-0004). |
| `org-exports` | **[PR #22]** | `application/zip` | 100 MB | Partes do ZIP da exportação; links de 120 s (head c6af9af); arquivos removidos depois de 24 h pela limpeza agendada (seção 4). |

Conferir depois das migrações: `select id, public, file_size_limit, allowed_mime_types from storage.buckets;` (todos
com `public = false`). O limite global de upload do projeto precisa ser de pelo menos 100 MB para o `org-exports`
(conferir na data no painel e no plano).

## 4. Agendamentos

A migração `m03_eap_progresso` tenta criar o snapshot semanal com `pg_cron` e segue com aviso se a extensão não
existir. **Conferir na data se o plano do projeto tem `pg_cron` e `pg_net`.** Sem eles, usar um agendador externo
(por exemplo GitHub Actions agendado) com as mesmas chamadas HTTP.

**Primeiro passo, antes das migrações:** em Database > Extensions, habilitar `pg_cron`, `pg_net` e `supabase_vault`
(Vault). Sem elas, as migrações seguem com aviso e os comandos abaixo falham.

Conferir o que já existe: `select jobname, schedule, command from cron.job;`

**A service key no Vault:**
- **De onde tirar:** painel do projeto, Project Settings > API Keys. É a chave `service_role` (legada) ou uma secret key
  (`sb_secret_*`).
- **Como guardar:** pela tela do Vault (Integrations > Vault, ou Database > Vault; conferir na data), criando o segredo
  `obra360_service_key`. Assim a chave não passa pelo SQL Editor nem fica no histórico de queries.
  - Se for preciso usar o SQL Editor, rodar `select vault.create_secret('<service key>', 'obra360_service_key');`
    numa aba nova, **sem salvar a query**, e fechar a aba em seguida.
  - Nunca colar a chave em arquivo do repositório, issue ou conversa.
- **Rotação** (chave exposta ou troca periódica):
  1. Gerar a chave nova no painel.
  2. Atualizar o Vault pela tela, ou com
     `select vault.update_secret((select id from vault.secrets where name = 'obra360_service_key'), '<chave nova>');`
     com o mesmo cuidado de não salvar a query.
  3. Revogar a antiga.
  4. Conferir em `net._http_response` que as limpezas seguintes respondem 200.
  - Com a chave legada, a troca passa pelo segredo JWT do projeto, que também troca a chave anon. Nesse caso é
    preciso refazer o build do frontend (seção 5b). Conferir na data.
- **Chave nova e gateway:** a secret key (`sb_secret_*`) não é JWT. Com ela, as funções chamadas pelo cron precisam de
  `--no-verify-jwt` (seção 1).

**Como usar os blocos abaixo:**
- os comandos estão comentados com `--`;
- tirar o `--` só das linhas do job que vai ser criado e rodar no SQL Editor;
- trocar `<projeto>` pelo id do projeto;
- o snapshot semanal só precisa ser criado se `cron.job` ainda não tiver `obra360-weekly-progress-snapshots`, porque a
  migração `m03_eap_progresso` já o cria quando o `pg_cron` existe.

As chamadas de `project-pdf` e `project-photo` não mandam o cabeçalho `apikey`, porque com a chave legada ele não é
preciso. Se o gateway recusar com a chave nova, acrescentar
`'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'obra360_service_key')` nas duas.

```sql
-- Snapshot semanal de progresso (main): domingo 23h em America/Sao_Paulo = segunda 02h UTC.
-- select cron.schedule('obra360-weekly-progress-snapshots', '0 2 * * 1',
--   'select app.take_weekly_progress_snapshots()');

-- As limpezas chamam as funções com a service key, lida do Vault (segredo obra360_service_key), nunca do texto do job.

-- Limpeza de PDFs com envio não concluído (main), diária às 03h UTC.
-- select cron.schedule('obra360-cleanup-project-pdf', '0 3 * * *', $$
--   select net.http_post(
--     url := 'https://<projeto>.supabase.co/functions/v1/project-pdf?action=cleanup',
--     headers := jsonb_build_object('Authorization', 'Bearer ' ||
--       (select decrypted_secret from vault.decrypted_secrets where name = 'obra360_service_key')),
--     body := '{}'::jsonb)
-- $$);

-- Limpeza de fotos com envio não concluído há 7 dias (main), diária às 03h10 UTC.
-- select cron.schedule('obra360-cleanup-project-photo', '10 3 * * *', $$
--   select net.http_post(
--     url := 'https://<projeto>.supabase.co/functions/v1/project-photo?action=cleanup',
--     headers := jsonb_build_object('Authorization', 'Bearer ' ||
--       (select decrypted_secret from vault.decrypted_secrets where name = 'obra360_service_key')),
--     body := '{}'::jsonb)
-- $$);

-- [PR #22] ZIPs de exportação vencidos: agendador externo, não pg_cron (ver abaixo).
```

**[PR #22] Limpeza dos ZIPs vencidos (obrigatória, agendador externo):**
- **Por que não `pg_cron`:** desde o head c199c5c (mantido no c6af9af) a limpeza só acontece pela ação `cleanup`. Apagar objetos exige a API
  do Storage, e a resposta precisa de retentativa (C-04-execucao.md).
- **Quando:** uma vez por dia, por exemplo às 03:00 UTC, com o agendador fora do banco (por exemplo, um GitHub Actions
  agendado).
- **Chamada:**
  `curl -fsS -X POST "$SUPABASE_URL/functions/v1/data-export" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json" -d '{"action":"cleanup"}'`.
- **Respostas:**
  - 200 quando tudo foi limpo;
  - 502 enquanto restar lote pendente: repetir a cada 5 min, até 12 vezes, até vir 200;
  - alertar se não houver 200 em 48 h.
- **Chave:** a service key fica só no segredo do agendador, nunca no repositório nem no texto do workflow. Na rotação
  (acima), atualizar também esse segredo.
- **Sem o agendamento:** um ZIP vencido de empresa que nunca mais gera links fica no bucket. Mesmo assim, nenhum link
  novo é assinado depois do vencimento.

- **[PR #12]** RDO em PDF: as tentativas antigas (`app.daily_report_pdf_attempts`) são apagadas dentro de cada
  preparação; não há agendamento.
- **[PR #21]** Relatórios: conferir no PR se há limpeza de reservas de PDF (`app.report_pdf_leases`) ou de links
  vencidos que precise de agendamento; até lá, nenhum job.
- Desligar um job: `select cron.unschedule('<jobname>');`

## 5. Ordem de aplicação das migrações

Aplicar em ordem de nome (é a ordem do `supabase db push`). Cada uma tem a reversão no próprio cabeçalho ou no doc
de delegação do módulo.

1. `20261201000100_m01_helpers` → `20261201000200_m01_identidade` → `20261201000300_m01_rpcs` →
   `20261202000100_m01_fix_revisao_g03`
2. `20261203000100_painel_plataforma`
3. `20261204000100_c01_clientes_obras` → `20261205000100_c01b_endurecimento`
4. `20261206000100_m03_eap_progresso` → `20261206000200_m03_guard_project_access` → `20261207000100_m03b_templates_eap`
5. `20261208000100_m04a_fila_offline` → `20261209000100_m04b_fotos` → `20261209000200_m04b_permissao_fila`
6. `20261210000100_c02_rdo` → `20261211000100_m07a_fvs_nc`
7. `20261213000100_g02_portal_cliente` → `20261213000300_m07b_fvs_fotos` → `20261214000100_g02_linha_do_tempo_imutavel`
   → `20261214000200_c02_rdo_pdf` **[PR #12]**
8. `20261217000100_c04_exportacao` **[PR #22]**
9. `20261222000100_c03_relatorios_ciencia` → `20261222000200_c03_exportacao` **[PR #21]** (a segunda inclui as
   tabelas do C-03 na lista de exportação do C-04; o pgTAP 21 aponta as que faltarem)

A migração do PDF de RDO (PR #12) ficava entre migrações já na main (`20261213000200`); resolvido com a renomeação
para `20261214000200`, depois da última da main. O C-03 (PR #21) foi renomeado do mesmo jeito para `20261222…`,
depois de `20261221000100_membros_permissoes`. Não é preciso `--include-all`.

Antes de aplicar em produção:
1. **Homologação primeiro:**
   - aplicar as mesmas migrações num projeto de homologação;
   - rodar o pgTAP (`supabase test db`), os testes do banco.
2. **Conferir o projeto ligado** (seção 0) e rodar `supabase db push --dry-run`. Ele lista as migrações que vão entrar.
3. **Backup:**
   - Com PITR ou backups diários do plano: anotar o horário antes do push (plano e retenção: conferir na data).
   - Sem eles: `supabase db dump -f <arquivo>.sql` (estrutura) e `supabase db dump --data-only -f <arquivo>-dados.sql`
     (dados).
   - O dump tem dado pessoal: tratar como descrito na seção 0.
4. **Aplicar:** `supabase db push`.

Se o `db push` falhar no meio:
- cada migração roda na própria transação, então as que já entraram ficam e a que falhou não fica;
- ler o erro, corrigir com uma migração nova (nunca editar uma já aplicada) e rodar de novo;
- conferir o histórico com `supabase migration list`.

Restauração:
- Pelo painel (Database > Backups ou PITR), se o plano tiver.
- Sem o painel: com `psql` e o arquivo do dump, num banco limpo. Conferir antes em homologação.

Depois de reverter uma migração à mão (seção 7), alinhar o histórico com
`supabase migration repair --status reverted <versão>`.

## 5b. Frontend estático e cabeçalhos de segurança **[DEPLOY-01]**

Hospedagem: Cloudflare Workers Static Assets (ADR-0007), configurada em `wrangler.jsonc`: só assets, sem Worker
próprio, e `not_found_handling = "none"`.
- O fallback "single-page-application" ficou de fora porque devolveria `index.html` com 200 para qualquer arquivo
  ausente, inclusive um chunk antigo em `/assets/*`, que ainda levaria o cache imutável.
- As rotas do app vão para o `index.html` por `public/_redirects` (reescrita 200). O teste `src/app/spaRoutes.spec.ts`
  falha se uma rota do router ficar sem linha ali.
- Endereço fora das rotas do app dá 404.

1. Build com as variáveis **do ambiente de destino** (todas públicas; ver seção 2):
   - Linux, macOS ou Git Bash:
     `VITE_SUPABASE_URL=https://<projeto>.supabase.co VITE_SUPABASE_ANON_KEY=<chave pública> VITE_APP_NAME=<nome> npm run build`.
   - Windows PowerShell:
     `$env:VITE_SUPABASE_URL='https://<projeto>.supabase.co'; $env:VITE_SUPABASE_ANON_KEY='<chave pública>'; $env:VITE_APP_NAME='<nome>'; npm run build`.
   - O build gera `dist/_headers` a partir do modelo `public/_headers`, com a origem de `VITE_SUPABASE_URL` na CSP
     (`connect-src` e `img-src`).
   - **Sem a variável, o build falha.** Nada de origem fixa no código.
   - Build feito para um projeto e publicado em outro quebra a API e as fotos por CSP. Refazer o build por ambiente.
2. Conferir `dist/_headers` antes de publicar: nenhum `{{SUPABASE_ORIGIN}}` sobrando, e a origem é a do projeto certo.
3. Publicar: `npx wrangler deploy`, ou a action no CI quando existir.
   - A publicação usa `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` como segredos do GitHub, nunca no repositório.
   - Esse é o **token de deploy**, só com permissão de editar Workers. Não é o token de Browser Rendering da seção 2.
   - A hospedagem é **Workers Static Assets**, não Cloudflare Pages. Não criar um projeto Pages no painel: o
     `wrangler deploy` cria e atualiza o Worker sozinho.
4. Conferir na URL publicada (no Windows PowerShell, usar `curl.exe`, porque `curl` é outro comando ali):
   - `curl -sI https://<domínio>/` traz `content-security-policy`, `strict-transport-security`,
     `x-content-type-options: nosniff`, `referrer-policy` e `permissions-policy`, e `cache-control: no-cache`;
   - `curl -sI https://<domínio>/assets/<arquivo>.js` traz `cache-control: public, max-age=31536000, immutable`;
   - **[HIPÓTESE a confirmar no 1º deploy]** a documentação não garante estes dois pontos, e ainda não foram testados
     no Cloudflare:
     - `curl -sI https://<domínio>/org/x/obras/y/eap` dá 200 com HTML (a reescrita do `_redirects`);
     - `curl -sI https://<domínio>/assets/nao-existe.js` dá **404**, sem `immutable`.
     Se o 404 vier com `immutable`, registrar aqui e avaliar um Worker só para `/assets/*` (novo ADR).
   - **[PR #45, head 38c9e5f]** o 404 usa a página própria (`public/404.html`, `not_found_handling: "404-page"`).
     No primeiro deploy, conferir com `curl -sI https://<domínio>/nao-existe` e com o `/assets/nao-existe.js` se o
     `_headers` também vale na resposta 404: CSP, HSTS, `nosniff`, COOP e, em `/assets/*`, CORP.
   - no console do navegador, nenhuma violação de CSP (o E2E `playwright.headers.config.ts` cobre isso no CI).
5. PWA (#39): `sw.js`, `registerSW.js` e `manifest.webmanifest` já saem com `no-cache, must-revalidate`, e a CSP já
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
   - Ao trocar a origem temporária pelo domínio próprio, atualizar também `*_ALLOWED_ORIGIN` (seção 2) e as URLs da
     autenticação (seção 0).
   - Se entrar um serviço externo (ex.: monitoramento de erros), a origem dele precisa ser acrescentada à CSP no
     modelo `public/_headers`. Sem isso, o navegador bloqueia.

## 6. Checklist de fumaça pós-deploy

Usar uma empresa e uma obra **DEMONSTRATIVO**, nunca dados de cliente real.

- [ ] **Login**:
  - entrar com e-mail; o link chega e volta ao domínio certo, não a `localhost`;
  - o aceite de termos grava a versão;
  - criar empresa;
  - convidar engenheiro e cliente; os dois aceitam o convite pelo e-mail.
- [ ] **Qualidade**: preencher uma FVS com item reprovado; a NC abre vinculada; aprovar depois da correção.
- [ ] **Storage fechado**: abrir direto
  `https://<projeto>.supabase.co/storage/v1/object/public/org-files/<qualquer caminho>`; a resposta é erro, não arquivo.
- [ ] **HTTPS**: `http://<domínio>/` redireciona para `https://`.
- [ ] **Obra e EAP**: criar obra, aplicar modelo de EAP, lançar progresso; o percentual da obra muda.
- [ ] **Foto**: no celular (modo campo), foto do serviço em até 3 toques; aparece na obra; a variante do cliente não
      tem EXIF. Para conferir, baixar a foto pelo portal e abrir as propriedades do arquivo (Windows: Propriedades >
      Detalhes). Não pode haver GPS nem modelo do aparelho.
- [ ] **Offline**: modo avião, registrar progresso e foto, voltar a conexão; o indicador de pendentes zera.
- [ ] **RDO**: abrir, preencher, fechar; o fechado não aceita edição, só adendo.
- [ ] **PDF de documento**: enviar PDF, abrir pela tela (link curto).
- [ ] **PDF real de RDO** **[PR #12]**: exportar um período; o PDF abre, tem o aviso do ADR-0006 e o rodapé com a
      exportação; o segundo pedido idêntico reaproveita o arquivo.
- [ ] **Relatório e ciência** **[PR #21]**: gerar relatório, compartilhar link, abrir no celular sem login, registrar
      ciência; revogar o link e conferir que ele deixa de abrir.
- [ ] **Portal**: entrar como cliente; vê só a própria obra, avisos publicados e fotos marcadas como visíveis.
- [ ] **Exportação** **[PR #22]**: como admin, solicitar; acompanhar até "Pronta"; gerar links; baixar as partes; o
      `manifest.json` confere (contagens e SHA-256); engenheiro não vê a tela.
- [ ] **Agendamentos**:
  - `select * from cron.job_run_details order by start_time desc limit 10;` sem erro depois da primeira execução. Essa
    consulta só mostra se o SQL do job rodou.
  - A resposta HTTP das limpezas fica em
    `select id, status_code, content from net._http_response order by created desc limit 10;`, que deve vir com 200.
  - Os logs de cada função ficam no painel, em Edge Functions > (a função) > Logs.
- [ ] **Isolamento**: com um usuário da empresa B, nenhuma obra, foto ou exportação da empresa A aparece.

## 7. Reversão

Antes de qualquer comando abaixo, conferir o projeto ligado (seção 0).

- **Frontend**: publicar de novo o build anterior (o app não guarda estado no servidor do frontend). No Workers:
  `npx wrangler rollback`, ou `wrangler deploy` a partir do commit anterior. Se uma CSP nova bloquear algo, reverter
  o `public/_headers` e refazer o build.
- **Edge Functions**: `supabase functions deploy <nome>` a partir do commit anterior. Remover uma função nova:
  `supabase functions delete <nome>` (os dados no banco ficam).
- **Banco**: não há "down" automático. Cada migração documenta a reversão (cabeçalho do arquivo ou
  `docs/delegacao/<módulo>-execucao.md`). Reverter na ordem inversa da aplicação, só as migrações novas, e sempre
  depois do backup. Registros críticos (RDO fechado, FVS aprovada, ciência, auditoria) são imutáveis por desenho:
  reverter estrutura não pode apagar evidência (ADR-0004); na dúvida, desligar a funcionalidade no frontend e manter
  as tabelas.
- **Agendamentos**: `select cron.unschedule('<jobname>');`.
- **Segredos**: `supabase secrets unset <NOME>` para os que deixarem de ser usados; trocar a service key se ela tiver
  sido exposta.

## Pendências

- Decidir `verify_jwt` por função se o projeto usar as chaves novas (seção 1).
- Confirmar no PR #21 se há limpeza agendada de relatórios.
- Conferir na data:
  - `pg_cron` e `pg_net` no plano;
  - limite global de upload (o `org-exports` precisa de 100 MB e o plano gratuito pode ter menos);
  - PITR e backups;
  - plano e cota do Cloudflare Browser Rendering;
  - pausa automática do projeto gratuito da Supabase por inatividade;
  - tempo e memória das Edge Functions (ZIP de até 100 MB, PDFs);
  - egress e armazenamento;
  - limite de e-mails da autenticação.
- **[PR #22]** Agendar a rotina externa `cleanup` da exportação (seção 4), obrigatória.
- Criar o `supabase/config.toml` com o `verify_jwt` de cada função, depois de decidir (seção 1).
- Provedor de e-mail (avisos ao cliente e exportação pronta) ainda não existe: fora deste roteiro.

## Próximo passo

Depois do merge de #12, #21 e #22, refazer este roteiro numa homologação: aplicar as migrações do zero, publicar as
funções, configurar segredos e agendamentos e rodar o checklist da seção 6, registrando o resultado aqui.
