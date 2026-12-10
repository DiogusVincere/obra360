# C-04 — Execução: exportação completa dos dados da empresa

Brief: [C-04-exportacao.md](C-04-exportacao.md). Branch `feat/c-04-exportacao`.

## O que foi entregue

| Peça | Arquivo |
|---|---|
| Migração (tabela, lista de tabelas, RPCs, bucket) | `supabase/migrations/20261217000100_c04_exportacao.sql` |
| pgTAP | `supabase/tests/21_c04_exportacao.sql` |
| Edge Function | `supabase/functions/data-export/index.ts` |
| ZIP, CSV e divisão em partes (puro, testado no Vitest) | `supabase/functions/_shared/archive.ts` |
| Tela do admin | `src/features/data-export/` · rota `/org/:orgId/exportar-dados` (link na página da empresa, só para admin) |

### Fluxo

1. O admin clica em "Solicitar exportação". A função `data-export` (ação `request`) chama `request_data_export` com o
   token do usuário. O banco confere o papel `admin`, aplica as cotas e cria a linha `requested`.
2. Em segundo plano (`EdgeRuntime.waitUntil`), a função apaga os ZIPs vencidos (ver "Limpeza") e processa:
   `claim_data_export` reserva a exportação com um *lease* de 5 min, renovado a cada página.
3. Parte 1: para cada tabela da lista, páginas de 1.000 linhas (`data_export_page`) → `<tabela>.json` e
   `<tabela>.csv`, mais `manifest.json` (versão do formato e do schema, data, contagem e SHA-256 de cada arquivo).
4. Partes 2 em diante: arquivos guardados (`data_export_files`: variantes display, thumb e original de anexos concluídos)
   em `arquivos/<obra>/<anexo>/<variante>.<ext>`, até 40 MB ou 500 arquivos por parte, cada uma com
   `manifest-parte-NN.json` (origem, bytes, SHA-256 de cada arquivo).
5. Cada parte vai para `org-exports/<org>/<exportação>/parte-NN.zip` e é registrada (`record_data_export_part`, com
   bytes e SHA-256 do ZIP). No fim, `finish_data_export` marca `ready` com `expires_at = now() + 24 h`.
6. O admin acompanha o estado na tela (atualiza a cada 5 s enquanto há exportação em andamento) e clica em
   "Gerar links": a ação `links` lê a linha pela RLS (só admin da empresa) e assina cada parte até o fim do prazo de 24 h.

### Regras garantidas no banco

- Só `admin` ativo da empresa solicita e lê (`request_data_export` e RLS de `data_exports`). Engenheiro, colaborador,
  cliente, pessoa de fora, admin de outra empresa e anônimo recebem 42501 (pgTAP).
- Cotas por empresa, sob advisory lock: uma em andamento (`requested`/`running`) e 3 pedidos em 24 h corridas,
  contando os que falharam. Pedido parado há 10 min (nunca começou, ou reserva vencida há 10 min) vira `failed` e
  libera a vaga.
- Filtro estrito: as RPCs de leitura recebem só a exportação e o lease; a empresa vem da linha reservada, nunca do
  chamador. Tabela fora da lista é recusada. O pgTAP varre todas as páginas da empresa A e falha se aparecer qualquer id
  ou dado da empresa B; a função também aborta se uma linha vier com outra `organization_id`.
- Segredos e dados desnecessários fora: `invitations.token_hash`, `terms_acceptances.ip`/`user_agent`, `profiles.phone`;
  as mesmas chaves saem de `old_data`/`new_data` em `audit_logs`. A coluna `lease` não é legível por `authenticated`.
- Trilha de download: cada geração de links grava `last_links_by`/`last_links_at` e uma linha de auditoria.
- Contagens: o pgTAP confere `linhas exportadas = data_export_count = count(*)` por tabela.
- Auditoria: pedido (INSERT), cada troca de estado e cada geração de links, sem `lease`/`lease_until`
  (`app.audit_c01_redacted`); a renovação do lease não gera linha.
- `service_role` só lê `data_exports`: toda escrita passa pelas RPCs, que conferem estado e reserva. Parte registrada
  precisa ter número, bytes, SHA-256 e caminho `<org>/<exportação>/parte-NN.zip`.

## Lista de tabelas: ponto único

`app.data_export_tables` (na migração): nome, escopo (`organization_id`, `organization` ou `member_profile`), colunas
excluídas e ordem. **Para ampliar**: a migração do módulo que cria a tabela insere uma linha ali. O pgTAP 21 falha se
uma tabela do schema `public` ficar fora da lista sem estar na exclusão explícita do teste (hoje: `data_exports`,
`legal_documents`, `platform_announcements`, que não são dados da empresa).

Ficaram de fora por ainda estarem em PRs abertos: PDF do RDO (C-02, #12: tabelas no schema `app`, operacionais) e
relatórios (C-03). Quando entrarem no `main`, quem fizer o merge depois do C-04 precisa incluir as tabelas `public`
novas na lista; o pgTAP 21 aponta quais. Tabelas do schema `app` (filas, reservas, provas de fechamento) não são
exportadas: são controle interno, não dado de negócio.

## Decisões a validar

- [RECOMENDAÇÃO] `profiles.phone` fica de fora: o perfil é da pessoa e vale para várias empresas; nome e registro no
  conselho saem para identificar autores. Validar com o jurídico se o telefone deve sair.
- [RECOMENDAÇÃO] `terms_acceptances` sai sem IP e user agent (minimização); o aceite e o hash do documento ficam. Validar com o jurídico.
- E-mails antigos em `audit_logs` (convites, membros) saem: são dados da própria empresa. Validar.
- CSV com BOM (Excel em pt-BR) e texto iniciado por `= + - @` com apóstrofo (injeção de fórmula). O JSON guarda o valor
  original.
- ZIP sem compressão (método *stored*): fotos e PDFs já são comprimidos e qualquer sistema abre o arquivo.
- Limite de 3 por 24 h conta pedidos com falha, para não virar laço de reprocessamento.

## Limpeza dos ZIPs vencidos (sem pg_cron)

A cada pedido de exportação e a cada geração de links, a função chama `data_exports_to_clean` (até 20), lista o prefixo
`<org>/<exportação>/` no bucket, apaga os objetos e marca `mark_data_export_cleaned` (`ready` vencida vira `expired`;
`failed` só ganha `files_removed_at`). Listar o prefixo também apaga parte gravada e não registrada por uma invocação
que caiu. Limite: se nenhuma empresa pedir exportação, ZIPs vencidos ficam no bucket (o link já não abre, porque a
assinatura vale no máximo até `expires_at`). [RECOMENDAÇÃO] Quando houver agendador (pg_cron ou cron da Edge Function),
chamar a mesma limpeza uma vez por dia.

## Volume: 2.000 fotos (processamento em lotes)

Uma parte inteira fica em memória até o envio (o ZIP e o buffer final: cerca de 2 × 40 MB). 2.000 fotos de 300 KB
cabem em 15 partes de até 40 MB (teste Vitest). Para não estourar o tempo de uma invocação, a função processa partes
enquanto não passar de 90 s; depois devolve o lease (`release_data_export`) e chama a si mesma com a service key
(ação `continue`), que retoma da próxima parte ainda não registrada. Assim, cada invocação usa no máximo uma parte de
memória e cerca de 90 s mais o tempo da parte em curso.

[HIPÓTESE] Limites da Edge Function (memória ~256 MB, tempo de parede 150 s no plano gratuito e 400 s no pago):
**conferir na data**. Não medi com 2.000 fotos reais (sem Docker nesta etapa). Pendências do volume:

- Medir no ambiente de homologação: memória por parte, tempo de download de 40 MB do Storage, tamanho da parte 1 com
  `audit_logs` grande. A parte 1 monta cada tabela inteira em memória; com centenas de milhares de linhas de
  auditoria, dividir a tabela em arquivos de N linhas (`audit_logs-0001.json`…).
- A paginação usa `offset` ordenado pela chave primária: simples, mas fica lenta em tabelas muito grandes; trocar por
  paginação por chave (keyset) se a medição mostrar gargalo.
- A lista de arquivos é relida a cada invocação; um anexo novo no meio do processo entra numa parte posterior (as
  partes já gravadas não mudam). As tabelas também não são um retrato único no tempo: o manifest registra quando cada
  parte foi gerada.

## Pendências

- [HIPÓTESE] E-mail ao admin quando a exportação ficar pronta: o projeto não tem provedor de e-mail. Não implementado;
  a tela mostra o estado e os links. Decidir o provedor (ADR) e enviar só o aviso, nunca o link assinado por e-mail.
- Variável `DATA_EXPORT_ALLOWED_ORIGIN` (origem do app) precisa ser configurada no deploy da função, como
  `PROJECT_PDF_ALLOWED_ORIGIN`.
- `SCHEMA_VERSION` no manifest é uma constante da função: atualizar quando a lista de tabelas mudar.
- Teste de integração ponta a ponta (ZIP real varrido por id da empresa B) depende da pilha local; hoje a varredura é
  feita no pgTAP sobre o que as RPCs devolvem e no Vitest sobre o formato do ZIP.
- `src/shared/types/database.ts` foi editado à mão (tabela `data_exports`, enum e `request_data_export`); regenerar com
  `supabase gen types` quando a pilha estiver no ar.

## Reversão

```sql
drop function public.request_data_export(uuid), public.claim_data_export(uuid, uuid),
  public.release_data_export(uuid, uuid), public.data_export_tables(),
  public.data_export_page(uuid, uuid, text, bigint, int), public.data_export_count(uuid, uuid, text),
  public.data_export_files(uuid, uuid), public.record_data_export_part(uuid, uuid, jsonb),
  public.finish_data_export(uuid, uuid), public.fail_data_export(uuid, uuid, text),
  public.data_exports_to_clean(int), public.mark_data_export_cleaned(uuid),
  app.data_export_org(uuid, uuid), app.data_export_source(text);
drop table public.data_exports;
drop table app.data_export_tables;
drop type public.data_export_status;
-- Apagar antes os objetos do bucket pela API do Storage; depois:
delete from storage.buckets where id = 'org-exports';
```

## Como verificar

```bash
npm run lint
npm run typecheck
npx vitest run --pool=threads --maxWorkers=1
supabase test db   # pgTAP (inclui 21_c04_exportacao.sql)
```
