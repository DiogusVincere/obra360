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
2. Em segundo plano (`EdgeRuntime.waitUntil`), a função processa: `claim_data_export` reserva a exportação com um
   *lease* de 5 min, renovado a cada página, a cada lote de downloads e antes de cada envio.
3. Parte 1: para cada tabela da lista, páginas de 1.000 linhas (`data_export_page`) → `<tabela>.json` e
   `<tabela>.csv` (tabela com mais de 20 mil linhas sai em blocos `<tabela>-0001.json`…), mais `manifest.json`
   (versão do formato e do schema, data, contagem e SHA-256 de cada arquivo). Parte acima de 90 MB falha com erro claro.
4. Partes 2 em diante: arquivos guardados (`data_export_files`: variantes display, thumb e original de anexos concluídos
   até o início do processamento) em `arquivos/<obra>/<anexo>/<variante>.<ext>`, até 20 MB ou 200 arquivos por parte,
   4 downloads por vez, cada uma com
   `manifest-parte-NN.json` (origem, bytes, SHA-256 de cada arquivo).
5. Cada parte vai para `org-exports/<org>/<exportação>/parte-NN-<reserva>.zip` e é registrada (`record_data_export_part`, com
   bytes e SHA-256 do ZIP). No fim, `finish_data_export` marca `ready` com `expires_at = now() + 24 h`.
6. O admin acompanha o estado na tela (atualiza a cada 5 s enquanto há exportação em andamento) e clica em
   "Gerar links": a ação `links` lê a linha pela RLS (só admin da empresa), grava a trilha (`record_data_export_links`,
   que confere de novo o admin e o prazo) e assina cada parte por 2 min (120 s). A exportação fica disponível por 24 h e a
   tela gera links novos quando os anteriores vencem.

### Regras garantidas no banco

- Só `admin` ativo da empresa solicita e lê (`request_data_export` e RLS de `data_exports`). Engenheiro, colaborador,
  cliente, pessoa de fora, admin de outra empresa e anônimo recebem 42501 (pgTAP).
- Links: no máximo 10 gerações por hora por exportação (`P0429`, HTTP 429); cada geração grava uma linha de auditoria com o autor
  explícito (sem mexer no JWT). Perfis e `audit_logs` saem por lista branca de colunas; segredos somem em qualquer nível do JSON.
- E-mail de convite sem vínculo (`used_by` nulo: pendente, expirado ou revogado) sai como `[omitido: convite sem vínculo]` na tabela
  `invitations` e nas cópias históricas de `audit_logs` (`app.data_export_mask_invite`).
- Mensagem de 42501 no pedido é fixa na função; o código vai ao log do servidor, sem dado pessoal.

### Risco residual: link assinado repassável

O link assinado do Storage é um bearer: quem o receber pode baixar o ZIP sem sessão, durante os 120 s de validade, mesmo que o admin
perca o acesso nesse intervalo. Mitigações: validade de 120 s; admin ativo e empresa não suspensa são revalidados a cada geração
(`record_data_export_links`); cota de 10 gerações/hora e trilha de auditoria com o autor. Não há proxy de download nem uso único
(decisão: custo e complexidade maiores que o risco da janela). [RECOMENDAÇÃO] Reavaliar se o ZIP passar a conter dados mais sensíveis.
  A limpeza só fecha a exportação (inclusive com falha, auditada) se o bucket não tiver mais objetos dela.
- Cotas por empresa, sob advisory lock: uma em andamento (`requested`/`running`) e 3 pedidos em 24 h corridas,
  contando os que falharam. Pedido parado há 10 min (nunca começou, ou reserva vencida há 10 min) vira `failed` e
  libera a vaga.
- Filtro estrito: as RPCs de leitura recebem só a exportação e o lease; a empresa vem da linha reservada, nunca do
  chamador. Tabela fora da lista é recusada. O pgTAP varre todas as páginas da empresa A e falha se aparecer qualquer id
  ou dado da empresa B; a função também aborta se uma linha vier com outra `organization_id`.
- Segredos e dados desnecessários fora: `invitations.token_hash`, `terms_acceptances.ip`/`user_agent`, `profiles.phone`;
  as mesmas chaves saem de `old_data`/`new_data` em `audit_logs`. A coluna `lease` não é legível por `authenticated`.
- Trilha de download: cada geração de links grava `last_links_by`/`last_links_at` e uma linha de auditoria com
  `actor_id` de quem gerou; sem trilha, não há link.
- Contagens: o pgTAP confere `linhas exportadas = data_export_count = count(*)` por tabela.
- Auditoria: pedido (INSERT), cada troca de estado e cada geração de links, sem `lease`/`lease_until`
  (`app.audit_c01_redacted`); a renovação do lease não gera linha.
- `service_role` só lê `data_exports`: toda escrita passa pelas RPCs, que conferem estado e reserva. Parte registrada
  precisa ter número, bytes, SHA-256 e caminho `<org>/<exportação>/parte-NN-<reserva>.zip`.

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
- [RECOMENDAÇÃO] Empresa suspensa pela plataforma não exporta (`app.has_role` exclui empresa suspensa; pgTAP cobre).
  Portabilidade (LGPD art. 18) de empresa suspensa: decidir com produto e jurídico.
- Fotos originais (EXIF/GPS) e `attachment_locations` saem: são da empresa. A tela avisa que é material interno e de
  prova, que não deve ir a clientes.
- [RECOMENDAÇÃO] `terms_acceptances` sai sem IP e user agent (minimização); o aceite e o hash do documento ficam. Validar com o jurídico.
- E-mails antigos em `audit_logs` (convites, membros) saem: são dados da própria empresa. Validar.
- CSV com BOM (Excel em pt-BR) e texto iniciado por `= + - @` com apóstrofo (injeção de fórmula). O JSON guarda o valor
  original.
- ZIP sem compressão (método *stored*): fotos e PDFs já são comprimidos e qualquer sistema abre o arquivo.
- Limite de 3 por 24 h conta pedidos com falha, para não virar laço de reprocessamento.

## Limpeza dos ZIPs vencidos (sem pg_cron)

> **Atualização (18/12/2026):** na implantação, a rotina diária é um job do `pg_cron` com `pg_net` que chama a própria ação
> `cleanup` (o banco continua sem apagar objetos: quem apaga é a função, pela API do Storage). Bloco, conferência e como
> desligar estão no [roteiro](../implantacao/roteiro.md), seção 4. O texto abaixo vale para o caso sem `pg_cron`.

Só a ação `cleanup` (service key, rotina agendada externa; a ação `links` não limpa nada, para não gerar trabalho fora da cota), a função
primeiro marca como falha os processamentos abandonados (reserva vencida há 10 min ou pedido que nunca começou) de
qualquer empresa e depois reserva até 20 linhas (`data_exports_to_clean`, com `for update skip locked` e `cleanup_claimed_at`), lista o prefixo
`<org>/<exportação>/` no bucket em páginas de 1.000 até esvaziar, apaga os objetos e marca `mark_data_export_cleaned` (`ready` vencida vira `expired`;
`failed` só ganha `files_removed_at`). Listar o prefixo também apaga parte gravada e não registrada por uma invocação
que caiu. O `pg_cron` não resolve sozinho: apagar objetos exige a API do Storage (service key), e o #22 não ativa `pg_net`. Por isso a rotina é externa.

**Roteiro de implantação (obrigatório):** agendar 1x por dia (ex.: 03:00 UTC), com retentativa:

```
curl -fsS -X POST "$SUPABASE_URL/functions/v1/data-export" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json" -d '{"action":"cleanup"}'
```

A resposta é 200 quando tudo foi limpo e 502 enquanto restar lote pendente: repetir (a cada 5 min, até 12 vezes) até 200. Alertar se
não houver 200 em 48 h. A chave fica só no segredo do agendador (nunca no repositório). Sem o agendamento, um ZIP vencido de
empresa que nunca mais gera links fica no bucket, mas nenhum link novo é assinado depois de `expires_at`.

## Volume: 2.000 fotos (processamento em lotes)

Revisão (G-03 #22): 2.000 fotos são até 6.000 objetos (display, miniatura e original). O teste Vitest cobre esse
volume com partes de até 20 MB e 200 arquivos. Tamanho ausente no Storage usa o tamanho gravado no anexo; se ainda
faltar, o arquivo vai sozinho na parte.

Uma parte inteira fica em memória até o envio (o ZIP e o buffer final: cerca de 2 × 20 MB). Para não estourar o tempo
de uma invocação, a função processa partes enquanto não passar de 60 s desde o início da requisição; depois devolve o
lease (`release_data_export`, que também apaga o lease para a invocação antiga não marcar falha) e chama a si mesma
com a service key (ação `continue`, com `Authorization` e `apikey`). Só conta como entregue com resposta 202; após 3
tentativas sem 202, retoma a reserva, se ninguém a pegou, e marca falha. A lista de arquivos é cortada em
`started_at`: uma foto offline sincronizada no meio (id v7 antigo) não desloca as partes entre continuações.

**Estimativa sem pilha (não é medição real):**
- Planejamento: o Vitest gera 2.000 e 6.000 anexos sintéticos (tamanhos de 5 B a 15 MB e 3% sem tamanho) e confere
  que nenhuma parte passa de 20 MB nem de 200 arquivos, que todo arquivo cai em exatamente uma parte, na ordem, e que o
  plano se repete igual para a mesma lista (continuações).
- Memória do ZIP: 300 arquivos falsos de 100 KB (29,3 MB) somaram cerca de 60 MB de pico extra (`heapUsed` +
  `arrayBuffers`, Node no Vitest, 10/12/2026), ou seja, cerca de 2 vezes o conteúdo (os pedaços e o buffer final). Para
  uma parte de 20 MB, a estimativa é de 40 a 45 MB, mais os downloads em curso (4 por vez) e a cópia do envio. Isso
  fica abaixo dos ~256 MB da Edge Function (conferir na data), mas o runtime Deno e o envio ao Storage não foram
  medidos.

[HIPÓTESE] Se o projeto usar chaves `sb_secret_*` (não JWT) com `verify_jwt` ligado na função, o gateway recusa a
continuação: configurar `verify_jwt = false` para `data-export` (a função já valida o token) e conferir na data.

[HIPÓTESE] Limites da Edge Function (memória ~256 MB, tempo de parede 150 s no plano gratuito e 400 s no pago):
**conferir na data**. Não medi com 2.000 fotos reais (sem Docker nesta etapa). Pendências do volume:

- Medir no ambiente de homologação (a estimativa acima é do Node, sem Storage): memória por parte, tempo de download de 40 MB do Storage, tamanho da parte 1 com
  `audit_logs` grande. A parte 1 monta cada tabela inteira em memória; com centenas de milhares de linhas de
  auditoria, dividir a tabela em arquivos de N linhas (`audit_logs-0001.json`…).
- A paginação usa `offset` ordenado pela chave primária: simples, mas fica lenta em tabelas muito grandes; trocar por
  paginação por chave (keyset) se a medição mostrar gargalo.
- As tabelas não são um retrato único no tempo: o manifest registra quando cada parte foi gerada.

## Pendências

- [HIPÓTESE] E-mail ao admin quando a exportação ficar pronta: o projeto não tem provedor de e-mail. Não implementado;
  a tela mostra o estado e os links. Decidir o provedor (ADR) e enviar só o aviso, nunca o link assinado por e-mail.
- Agendar a ação `cleanup` (roteiro em "Limpeza dos ZIPs vencidos"; cron externo diário com a service key).
- Variável `DATA_EXPORT_ALLOWED_ORIGIN` (origem do app) precisa ser configurada no deploy da função, como
  `PROJECT_PDF_ALLOWED_ORIGIN`.
- `SCHEMA_VERSION` no manifest é uma constante da função: atualizar quando a lista de tabelas mudar.
- Teste de integração ponta a ponta (ZIP real varrido por id da empresa B) depende da pilha local; hoje a varredura é
  feita no pgTAP sobre o que as RPCs devolvem e no Vitest sobre o formato do ZIP.

## Reversão

```sql
drop function public.request_data_export(uuid), public.claim_data_export(uuid, uuid),
  public.release_data_export(uuid, uuid), public.data_export_tables(),
  public.data_export_page(uuid, uuid, text, bigint, int), public.data_export_count(uuid, uuid, text),
  public.data_export_files(uuid, uuid), public.record_data_export_part(uuid, uuid, jsonb),
  public.finish_data_export(uuid, uuid), public.fail_data_export(uuid, uuid, text),
  public.data_exports_to_clean(int), public.mark_data_export_cleaned(uuid),
  public.record_data_export_links(uuid, uuid), public.renew_data_export(uuid, uuid),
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
