# C-01 — Execução e revisão

[FATO] C-01 cobre US-04 a US-08. O cadastro guarda somente a máscara do CPF/CNPJ. O bucket `org-files` é privado. Novos PDFs enviados pela tela de ART/RRT/TRT ficam internos e preservam as versões anteriores. A publicação é feita na área Documentos.

[FATO] A retenção apenas da máscara substitui a previsão de consulta do número completo por administradores e engenheiros no brief C-01. [ADR-0010](../adr/0010-cpf-cnpj-mascarados.md)

[FATO] O cliente vê somente a versão explicitamente publicada. A projeção `list_published_project_documents` omite informações internas. Para baixar, o portal envia `{ attachmentId, download: true }` à função `project-pdf` com o JWT do cliente e recebe bytes de PDF, com nova verificação a cada requisição. Novas versões entram internas por padrão. [ADR-0011](../adr/0011-publicacao-versoes-auditoria-c01.md)

A troca de modalidade atualiza a visibilidade quando ela ainda coincide com o padrão anterior e conserva os valores personalizados. Alvarás são monitorados enquanto a obra está ativa. O lembrete de baixa também abrange obras em garantia com registro ativo.

## Execução local

Use a migração `20261204000100_c01_clientes_obras.sql` após as migrações da Fundação e do painel da plataforma. A suíte específica do C-01 é `07_c01_clientes_obras.sql`.

```sh
npm ci
npm run db:start
npx supabase migration up
npx supabase functions serve project-pdf
npm run dev
```

Use a configuração local do README. No painel, cadastre cliente e obra, vincule o cliente e abra **Documentos** ou **ART, RRT e TRT**.

Rode `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` e `npm run db:test`.

[FATO] Antes do rebase, o teste no navegador enviou duas versões, publicou o documento e baixou o PDF com os mesmos bytes do arquivo enviado.

## Operação e reversão

Em produção, publique a Edge Function `project-pdf` e agende um POST diário para `/functions/v1/project-pdf?action=cleanup` com `service_role` obtida do cofre do ambiente. A função processa até 200 reservas expiradas por chamada e preserva qualquer objeto com anexo registrado. [HIPÓTESE] O limite inicial é de 60 tentativas de envio por usuário e 180 por organização a cada hora.

[FATO] A suspensão impede downloads novos, reservas e confirmações de envio. URLs assinadas são privativas da equipe e expiram no prazo original de até cinco minutos, conforme o ADR-0004.

Configure `PROJECT_PDF_ALLOWED_ORIGIN` na função para restringir a origem do frontend em produção. O ambiente sem essa configuração aceita qualquer origem.

## Integração com os módulos 3 e 4

- O módulo 4 deve estender `attachment_kind`, o CHECK de `kind`, os CHECKs de MIME e tamanho e a lista `allowed_mime_types` do bucket privado `org-files`. Hoje o fluxo exige `document`, `application/pdf` e 5 bytes a 15 MiB.
- `attachments.storage_key` é gerada e única, no formato `org/{organization_id}/project/{project_id}/{attachment_id}/display`. A migração de fotos deve preservar essas chaves para os PDFs e acomodar as variantes do ADR-0004. Também deve adaptar o CHECK `sha256_stored = sha256_original` para fotos comprimidas.
- A única atualização aceita em `attachments` confirma um envio de `pending` para `complete` após localizar o objeto. Os carimbos de conclusão são definidos no servidor.
- A edição de `project_members.can_update_services` e `project_members.can_publish` fica para os módulos que consomem essas permissões. Os novos vínculos mantêm os valores padrão desabilitados.
- O cadastro arquiva a obra com `archived_at`, preservando o estado anterior para a restauração. Os leitores e as validações também reconhecem o status legado `archived`.

Para reverter o aplicativo, retire as rotas e desative a função e o agendamento. Preserve a base e o bucket quando houver registros ou PDFs. Este SQL desfaz a instalação em uma base vazia ou em uma cópia descartável da base.

```sql
drop trigger if exists bind_client_invitation on public.invitations;
alter table public.invitations drop constraint if exists invitations_c01_client_fk;
drop view public.project_indicators;
drop function if exists public.record_project_pdf(uuid, uuid, uuid, uuid, bigint, text, uuid, text, public.document_category, boolean, text);
drop function if exists public.record_project_pdf(uuid, uuid, uuid, uuid, bigint, text, uuid, text, public.document_category, boolean, text, boolean);
drop function public.reserve_project_pdf(uuid, uuid, uuid);
drop function public.expired_project_pdf_uploads();
drop function public.clear_expired_project_pdf_upload(uuid);
drop function public.create_client_invitation(uuid, uuid);
drop function public.revoke_client_access(uuid, uuid);
drop function public.save_client(uuid, text, public.person_type, uuid, text, text, text, text);
drop function public.set_client_document(uuid, uuid, text);
drop function public.can_download_project_pdf(uuid, boolean);
drop function public.list_published_project_documents(uuid, uuid);
drop function public.set_project_document_publication(uuid, uuid);
drop table app.project_pdf_uploads;
drop table public.technical_responsibilities, public.document_versions, public.documents,
  public.attachments, public.project_members, public.project_clients, public.projects, public.clients;
drop function app.bind_client_invitation(), app.clear_client_document_on_type_change(),
  app.mask_client_document(public.person_type, text), app.set_project_defaults(), app.default_client_visibility(public.contract_mode),
  app.can_read_project_client(uuid, uuid), app.can_read_client_internal(uuid, uuid),
  app.can_read_project_internal(uuid, uuid), app.can_manage_projects(uuid), app.guard_linked_client_email();
drop function if exists app.prevent_responsibility_cycle();
drop function app.audit_c01_redacted(), app.guard_attachment_change();
drop type public.person_type, public.project_type, public.contract_mode, public.project_status, public.attachment_kind,
  public.attachment_upload_status, public.document_category, public.technical_responsibility_type,
  public.technical_activity, public.technical_responsibility_status;
```

## Pendências

- Nova conferência da revisão cruzada e aprovação do merge.
- Publicação da função e agendamento da limpeza no ambiente de produção.
- Mudança solicitada à Fundação para serializar convites concorrentes também na RPC compartilhada `create_invitation`. Os convites emitidos pelo C-01 já usam trava por empresa e e-mail.
- Mudança solicitada à Fundação para aplicar a mesma redação ao e-mail na auditoria da tabela compartilhada `invitations`.

### Itens opcionais para revisão posterior

- Ampliar a sentinela com verificações de `FORCE ROW LEVEL SECURITY`, contratos das views e ausência de políticas diretas no bucket. Estender o bloqueio forçado a `projects` e `technical_responsibilities`.
- Rever a reconciliação de MIME e tamanho do bucket existente, comparar tamanho com metadados do objeto e avaliar quando reservar um envio na Edge Function. A origem permitida em produção depende de `PROJECT_PDF_ALLOWED_ORIGIN`.
- Especificar quais campos de visibilidade e contato ficam disponíveis aos colaboradores, se o vínculo aceita apenas colaboradores ativos e quais alterações REST continuam permitidas após arquivamento.

## Integração com a main

- `src/app/router.ts` registra as rotas do C-01 e preserva a proteção de `/dev`. `src/app/OrgHomeView.vue` integra clientes e obras ao painel e mantém o aviso de suspensão.
- `supabase/tests/01_sentinela_rls.sql` mantém o teste de escrita anônima da Fundação e a lista de helpers dos dois módulos. `src/shared/types/database.ts` foi regenerado após aplicar todas as migrações.

### Verificações após o rebase

- `supabase migration up` e `supabase db reset` passaram em uma instância descartável. A migração foi aplicada primeiro sobre a base da `main` já migrada.
- Após os ajustes da G-03, `supabase test db` passou em 7 arquivos e 441 verificações. A suíte cobre visibilidade, alertas, vínculo duplicado, arquivamento e suspensão.
- `npm run lint`, `npm run typecheck`, `npm run build` e `npm test -- --maxWorkers=1` passaram. O Vitest executou 35 testes.
- A Edge Function retornou HTTP 409 com mensagem de domínio para conflito na confirmação e obra arquivada. A limpeza autenticada retornou HTTP 200.
- No teste de navegador do rebase, o login por link de e-mail abriu o painel com Clientes e Obras. A obra foi criada e, após suspender a empresa, o painel mostrou o aviso e bloqueou a leitura e o cadastro também por link direto.

### Verificações da segunda revisão cruzada

- `npx supabase db reset` reaplicou as seis migrações em uma instância descartável. `npm run db:types` regenerou os tipos a partir dela.
- `npm run db:test` retornou `Result: PASS`, com 534 verificações em sete arquivos. A suíte prova publicação por versão, redação da auditoria, imutabilidade de anexos e a matriz de permissões solicitada.
- `npm run lint`, `npm run typecheck`, `npm test` e `npm run build` encerraram com código 0. O Vitest passou em 35 testes.
- No teste HTTP, o cliente viu apenas a versão 2, recebeu seus bytes sem cache e perdeu acesso ao despublicar. O pedido de URL assinada foi negado ao cliente e aceito para a equipe. O teste também confirmou o cadastro de TRT com Direção técnica e sem PDF.

## Próximo passo

[FATO] O C-02 depende do merge do C-01 e do módulo 4. Sequência preparada para quando a fila e os vínculos de fotos estiverem disponíveis. [Brief C-02](C-02-rdo.md)

1. **US-22** Reusar a fila para `daily_report.upsert_draft` e `daily_report_entry.create`. Provar reabertura offline, sincronização idempotente e reaproveitamento de efetivo e equipamentos do relatório anterior.
2. **US-23** Fechar em transação no servidor usando funções de hash e encadeamento da Fundação. No pgTAP, provar autorização, hash estável e imutabilidade após o fechamento. Se a fila chegar depois do fechamento, preservar o conteúdo local para a pessoa decidir se cria um adendo.
3. **US-24** Iniciar a exportação em PDF após o ADR-0006.
