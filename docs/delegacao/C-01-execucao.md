# C-01 — Execução e revisão

[FATO] C-01 cobre US-04 a US-08. O cadastro guarda somente a máscara do CPF/CNPJ. O bucket `org-files` é privado. Novos PDFs enviados pela tela de ART/RRT/TRT ficam internos e preservam as versões anteriores. A publicação é feita na área Documentos.

## Execução local

```sh
npm ci
npm run db:start
npx supabase migration up
npx supabase functions serve project-pdf
npm run dev
```

Use a configuração local do README. No painel, cadastre cliente e obra, vincule o cliente e abra **Documentos** ou **ART, RRT e TRT**.

Rode `npm run lint`, `npm run typecheck`, `npm test` e `npm run db:test`.

[FATO] A revisão passou em lint, typecheck, 5 testes Vitest e 289 verificações pgTAP. Em um Supabase descartável, o navegador cadastrou uma obra, enviou duas versões, publicou o documento e baixou o PDF com os mesmos bytes do arquivo enviado.

## Operação e reversão

Em produção, publique a Edge Function `project-pdf` e agende um POST diário para `/functions/v1/project-pdf?action=cleanup` com `service_role` obtida do cofre do ambiente. A função processa até 200 reservas expiradas por chamada e preserva qualquer objeto com anexo registrado. [HIPÓTESE] O limite inicial é de 60 tentativas de envio por usuário e 180 por organização a cada hora.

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
drop table app.project_pdf_uploads;
drop table public.technical_responsibilities, public.document_versions, public.documents,
  public.attachments, public.project_members, public.project_clients, public.projects, public.clients;
drop function app.bind_client_invitation(), app.clear_client_document_on_type_change(),
  app.mask_client_document(public.person_type, text), app.set_project_defaults(), app.default_client_visibility(public.contract_mode),
  app.can_read_attachment_client(uuid, uuid, uuid), app.can_read_document_client(uuid, uuid, uuid),
  app.can_read_project_client(uuid, uuid), app.can_read_client_internal(uuid, uuid),
  app.can_read_project_internal(uuid, uuid), app.can_manage_projects(uuid), app.guard_linked_client_email();
drop function if exists app.prevent_responsibility_cycle();
drop type public.person_type, public.project_type, public.contract_mode, public.project_status, public.attachment_kind,
  public.attachment_upload_status, public.document_category, public.technical_responsibility_type,
  public.technical_activity, public.technical_responsibility_status;
```

## Pendências

- Revisão cruzada G-03 no PR.
- Publicação da função e agendamento da limpeza no ambiente de produção.

## Próximo passo

[FATO] O C-02 depende do merge do C-01 e do módulo 4. Sequência preparada para quando a fila e os vínculos de fotos estiverem disponíveis. [Brief C-02](C-02-rdo.md)

1. **US-22** Reusar a fila para `daily_report.upsert_draft` e `daily_report_entry.create`. Provar reabertura offline, sincronização idempotente e reaproveitamento de efetivo e equipamentos do relatório anterior.
2. **US-23** Fechar em transação no servidor usando funções de hash e encadeamento da Fundação. No pgTAP, provar autorização, hash estável e imutabilidade após o fechamento. Se a fila chegar depois do fechamento, preservar o conteúdo local para a pessoa decidir se cria um adendo.
3. **US-24** Iniciar a exportação em PDF após o ADR-0006.
