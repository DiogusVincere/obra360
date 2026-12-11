# Roteiro de implantação (Supabase + frontend)

Data: 10/12/2026 · Base: `origin/main` em `5339279`, mais os PRs abertos #12 (RDO em PDF), #21 (relatórios, ciência e
links) e #22 (exportação dos dados). Itens marcados **[PR #N]** só valem depois do merge desse PR.
Preços, limites e planos de fornecedor (Supabase, Cloudflare): **conferir na data**. Este roteiro lista só nomes de
variáveis e segredos, nunca valores; os valores ficam no cofre do ambiente.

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

- `*_ALLOWED_ORIGIN`: origem exata do frontend (por exemplo `https://app.exemplo.com.br`, sem barra no fim). Sem ela,
  a função responde 503 ao navegador.
- `CLOUDFLARE_API_TOKEN`: token com permissão só de Browser Rendering na conta (ADR-0006). Plano, cota e preço do
  Browser Rendering: conferir na data.

Frontend (build): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (chave pública) e `VITE_APP_NAME` (nome do produto é
configuração, risco de marca).

## 3. Buckets

Criados pelas migrações; todos privados, sem política em `storage.objects` para `anon`/`authenticated`. Todo acesso
passa pelas funções (service role), depois da checagem de permissão no banco, com URL assinada curta.

| Bucket | Origem | Tipos | Tamanho máx. | Observações |
|---|---|---|---|---|
| `org-files` | main | `application/pdf`, `image/jpeg`, `image/webp` | 15 MB | Documentos, fotos (display, miniatura, original) e PDFs de RDO/relatório **[PR #12/#21]**. Trigger `protect_photo_objects` impede apagar ou trocar objeto de foto registrada (evidência, ADR-0004). |
| `org-exports` | **[PR #22]** | `application/zip` | 100 MB | Partes do ZIP da exportação; links de 10 min; arquivos removidos depois de 24 h pela limpeza. |

Conferir depois das migrações: `select id, public, file_size_limit, allowed_mime_types from storage.buckets;` (todos
com `public = false`). O limite global de upload do projeto precisa ser de pelo menos 100 MB para o `org-exports`
(conferir na data no painel e no plano).

## 4. Agendamentos

A migração `m03_eap_progresso` tenta criar o snapshot semanal com `pg_cron` e segue com aviso se a extensão não
existir. **Conferir na data se o plano do projeto tem `pg_cron` e `pg_net`.** Sem eles, usar um agendador externo
(por exemplo GitHub Actions agendado) com as mesmas chamadas HTTP.

Conferir o que já existe: `select jobname, schedule, command from cron.job;`

```sql
-- Snapshot semanal de progresso (main): domingo 23h em America/Sao_Paulo = segunda 02h UTC.
-- select cron.schedule('obra360-weekly-progress-snapshots', '0 2 * * 1',
--   'select app.take_weekly_progress_snapshots()');

-- As limpezas chamam as funções com a service key. Guardar a chave no Vault, nunca no texto do job:
-- select vault.create_secret('<service key>', 'obra360_service_key');   -- executar à mão, fora do repositório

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

-- [PR #22] ZIPs de exportação vencidos e processamentos abandonados, diária às 03h20 UTC.
-- select cron.schedule('obra360-cleanup-data-export', '20 3 * * *', $$
--   select net.http_post(
--     url := 'https://<projeto>.supabase.co/functions/v1/data-export',
--     headers := jsonb_build_object('Authorization', 'Bearer ' ||
--       (select decrypted_secret from vault.decrypted_secrets where name = 'obra360_service_key'),
--       'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'obra360_service_key')),
--     body := '{"action": "cleanup"}'::jsonb)
-- $$);
```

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
8. `20261215000100_c03_relatorios_ciencia` **[PR #21]** (o #21 parte do #12: mergear o #12 antes)
9. `20261217000100_c04_exportacao` **[PR #22]** (a lista de tabelas exportadas precisa incluir as tabelas `public`
   do #21; o pgTAP 21 aponta as que faltarem)

A migração do PDF de RDO (PR #12) ficava entre migrações já na main (`20261213000200`); resolvido com a renomeação
para `20261214000200`, depois da última da main. Não é preciso `--include-all`.

Antes de aplicar em produção: `supabase db push --dry-run`, backup (ou PITR, conforme o plano: conferir na data) e
rodar o pgTAP (`supabase test db`) num ambiente de homologação com as mesmas migrações.

## 5b. Frontend estático e cabeçalhos de segurança **[DEPLOY-01]**

Hospedagem: Cloudflare Workers Static Assets (ADR-0007), configurada em `wrangler.jsonc`: só assets, sem Worker
próprio, e `not_found_handling = "none"`.
- O fallback "single-page-application" ficou de fora porque devolveria `index.html` com 200 para qualquer arquivo
  ausente, inclusive um chunk antigo em `/assets/*`, que ainda levaria o cache imutável.
- As rotas do app vão para o `index.html` por `public/_redirects` (reescrita 200). O teste `src/app/spaRoutes.spec.ts`
  falha se uma rota do router ficar sem linha ali.
- Endereço fora das rotas do app dá 404.

1. Build com as variáveis **do ambiente de destino**:
   `VITE_SUPABASE_URL=https://<projeto>.supabase.co VITE_SUPABASE_ANON_KEY=<chave pública> npm run build`.
   - O build gera `dist/_headers` a partir do modelo `public/_headers`, com a origem de `VITE_SUPABASE_URL` na CSP
     (`connect-src` e `img-src`).
   - **Sem a variável, o build falha.** Nada de origem fixa no código.
   - Build feito para um projeto e publicado em outro quebra a API e as fotos por CSP. Refazer o build por ambiente.
2. Conferir `dist/_headers` antes de publicar: nenhum `{{SUPABASE_ORIGIN}}` sobrando, e a origem é a do projeto certo.
3. Publicar: `npx wrangler deploy`, ou a action no CI quando existir. Precisa de `CLOUDFLARE_API_TOKEN` e
   `CLOUDFLARE_ACCOUNT_ID` como segredos do GitHub, nunca no repositório.
4. Conferir na URL publicada:
   - `curl -sI https://<domínio>/` traz `content-security-policy`, `strict-transport-security`,
     `x-content-type-options: nosniff`, `referrer-policy` e `permissions-policy`, e `cache-control: no-cache`;
   - `curl -sI https://<domínio>/assets/<arquivo>.js` traz `cache-control: public, max-age=31536000, immutable`;
   - **[HIPÓTESE a confirmar no 1º deploy]** a documentação não garante estes dois pontos, e ainda não foram testados
     no Cloudflare:
     - `curl -sI https://<domínio>/org/x/obras/y/eap` dá 200 com HTML (a reescrita do `_redirects`);
     - `curl -sI https://<domínio>/assets/nao-existe.js` dá **404**, sem `immutable`.
     Se o 404 vier com `immutable`, registrar aqui e avaliar um Worker só para `/assets/*` (novo ADR).
   - no console do navegador, nenhuma violação de CSP (o E2E `playwright.headers.config.ts` cobre isso no CI).
5. PWA (#39): `sw.js`, `registerSW.js` e `manifest.webmanifest` já saem com `no-cache, must-revalidate`, e a CSP já
   tem `worker-src 'self'` e `manifest-src 'self'`.
6. CSP sem `wss://`: o app não usa Realtime. Logotipo do portal só do Storage do projeto: URL de outro domínio cai
   no monograma, e a CSP não é afrouxada para ele.
7. Domínio e serviço extra:
   - Domínio próprio: o DNS precisa estar na Cloudflare (ADR-0007).
   - Se entrar um serviço externo (ex.: monitoramento de erros), a origem dele precisa ser acrescentada à CSP no
     modelo `public/_headers`. Sem isso, o navegador bloqueia.

## 6. Checklist de fumaça pós-deploy

Usar uma empresa e uma obra **DEMONSTRATIVO**, nunca dados de cliente real.

- [ ] **Login**: entrar com e-mail; aceite de termos grava versão; criar empresa; convidar engenheiro e cliente.
- [ ] **Obra e EAP**: criar obra, aplicar modelo de EAP, lançar progresso; o percentual da obra muda.
- [ ] **Foto**: no celular (modo campo), foto do serviço em até 3 toques; aparece na obra; a variante do cliente não
      tem EXIF (baixar e conferir).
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
- [ ] **Agendamentos**: `select * from cron.job_run_details order by start_time desc limit 10;` sem erro depois da
      primeira execução.
- [ ] **Isolamento**: com um usuário da empresa B, nenhuma obra, foto ou exportação da empresa A aparece.

## 7. Reversão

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
- Conferir na data: `pg_cron`/`pg_net` no plano, limite global de upload, PITR, plano e cota do Cloudflare Browser
  Rendering.
- Provedor de e-mail (avisos ao cliente e exportação pronta) ainda não existe: fora deste roteiro.

## Próximo passo

Depois do merge de #12, #21 e #22, refazer este roteiro numa homologação: aplicar as migrações do zero, publicar as
funções, configurar segredos e agendamentos e rodar o checklist da seção 6, registrando o resultado aqui.
