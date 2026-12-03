# C-01b — Endurecimento

## Implantação

Aplique `20261205000100_c01b_endurecimento.sql` depois do C-01. Em produção, configure `PROJECT_PDF_ALLOWED_ORIGIN` com a origem do frontend antes de publicar a versão nova de `project-pdf`. A checagem de origem vale só para as chamadas do navegador (preflight, download e envio). A limpeza `?action=cleanup`, com a service key, não depende dela. Use uma origem HTTP(S) exata, sem caminho ou barra final. Para desenvolvimento, coloque `PROJECT_PDF_ALLOWED_ORIGIN=http://localhost:5173` em um arquivo local ignorado pelo Git e rode `npx supabase functions serve project-pdf --env-file <arquivo>`.

## Comportamentos

- A sentinela exige FORCE RLS nas tabelas do C-01, `security_invoker=true` nas views públicas e impede políticas diretas para `org-files`. A migração restabelece o bucket privado com PDF de até 15 MiB. A confirmação compara os bytes declarados ao tamanho do objeto informado pelo Storage.
- `client_visibility` exige `costs` e `invoices` booleanos. A migração preserva booleanos existentes e oculta opções inválidas ou ausentes. Chaves fora do contrato são retiradas, com o valor anterior na auditoria de `projects`.
- A atribuição e a reativação de colaboradores exigem um membro ativo com papel de colaborador. O arquivamento de vínculos históricos continua disponível.
- Empresas e obras arquivadas mantêm leitura histórica conforme o papel e bloqueiam alterações de negócio. A ação explícita **Reativar obra** usa `restore_c01_project` para mudar apenas o arquivamento. O estado anterior é mantido quando está armazenado, e registros legados cujo estado é `archived` voltam para planejamento.
- Revogar acesso funciona mesmo com empresa ou obra arquivada (LGPD). Em `project_members` e `project_clients`, o `UPDATE` que só preenche `archived_at` ou só muda `can_publish`, `can_update_services` ou `can_acknowledge` para `false` passa pelos gatilhos de arquivamento e de colaborador ativo (`app.c01_is_access_revocation`).
- O colaborador consulta contatos por projeção. Quem não gerencia obras vê só clientes ativos, mesmo com vínculo ativo, e `p_archived` é ignorado. [ADR-0012](../adr/0012-contatos-de-clientes-em-campo.md)
- `restore_c01_project` grava em `projects`, que tem FORCE RLS, como dono da função. Esse dono precisa de BYPASSRLS, e a sentinela verifica isso.
- A Fundação serializa a emissão de convites por empresa/e-mail e por emissor para preservar a cota. Novas entradas da auditoria de convites omitem e-mail e hash do token. Entradas históricas continuam sujeitas à regra append-only.

## Reversão

Reverta a versão das telas e da função `project-pdf` junto com o banco. Em uma nova migração de reversão:

1. Retire os gatilhos `guard_parent_archive` e `guard_project_member`, as funções correspondentes e `app.c01_is_access_revocation`, a política `projects_block_archived_update` e as RPCs `restore_c01_project` e `list_c01_client_contacts`. Reponha `clients_select` com a expressão da migração C-01.
2. Retire `projects_client_visibility_flags_check` e retorne `projects` e `technical_responsibilities` ao estado anterior de FORCE RLS. Caso necessário, recupere as opções normalizadas pela auditoria de `projects`, preservando edições posteriores legítimas.
3. Reponha os corpos anteriores de `record_project_pdf` e `create_invitation` das migrações C-01 e Fundação. Retorne o gatilho `audit` de `invitations` a `app.audit()` somente se a reversão da proteção de e-mail for aprovada. Nenhuma reversão exige remover PDFs.
